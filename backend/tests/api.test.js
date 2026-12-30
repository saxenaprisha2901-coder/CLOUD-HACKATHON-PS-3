import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { SYSTEM_PARAMS } from '../src/config.js';
import { validateUploadedFile } from '../src/utils/fileValidation.js';
import { sha256Hex } from '../src/utils/hash.js';
import { formatMB } from '../src/utils/format.js';
import { createApp } from '../src/app.js';

/**
 * Minimal real PDF / PNG / JPG / DOCX byte fixtures (valid magic bytes)
 */
function makePdf(tag = 'doc', extraBytes = 0) {
  const base = Buffer.from(`%PDF-1.4\n1 0 obj\n(CampusDrive ${tag})\nendobj\n%%EOF\n`);
  if (extraBytes <= base.length) return base;
  return Buffer.concat([base, Buffer.alloc(extraBytes - base.length, 0x20)]);
}

function makePng(tag = 'img') {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, Buffer.from(tag)]);
}

function makeJpg(tag = 'photo') {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(tag)]);
}

function makeDocx(tag = 'notes') {
  return Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(tag)]);
}

/**
 * In-memory cloud object storage adapter used ONLY in automated tests.
 * Verifies exact put/get/delete lifecycle and zero orphaned blobs.
 */
function createInMemoryStorage() {
  const objects = new Map();
  return {
    provider: 'memory-test',
    bucket: 'test-bucket',
    objects,
    async putObject({ objectKey, buffer, mimeType }) {
      objects.set(objectKey, { buffer: Buffer.from(buffer), mimeType });
      return { objectKey };
    },
    async getObjectBuffer(objectKey) {
      const item = objects.get(objectKey);
      if (!item) throw new Error(`Object not found: ${objectKey}`);
      return Buffer.from(item.buffer);
    },
    async deleteObject(objectKey) {
      objects.delete(objectKey);
    },
  };
}

/**
 * Stateful in-memory Postgres-compatible query engine tailored to CampusDrive's
 * exact SQL queries so we can test EVERY HTTP route, transaction, tenant isolation
 * rule, dedup counter, version pruning rule, share expiry, and activity log end-to-end.
 */
function createFakePool() {
  const state = {
    tenants: [],
    users: [],
    storage_objects: [],
    files: [],
    file_versions: [],
    share_links: [],
    activity_logs: [],
    usage_snapshots: [],
  };

  function runQuery(rawSql, params = []) {
    const sql = rawSql.replace(/\s+/g, ' ').trim();

    if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(sql)) return { rows: [] };
    if (/^SELECT id FROM tenants WHERE id = \$1 FOR UPDATE/i.test(sql)) {
      return { rows: state.tenants.filter((t) => t.id === params[0]).map((t) => ({ id: t.id })) };
    }
    if (/^SELECT id FROM users WHERE email = \$1/i.test(sql)) {
      return { rows: state.users.filter((u) => u.email === params[0]).map((u) => ({ id: u.id })) };
    }
    if (/^INSERT INTO tenants /i.test(sql)) {
      const row = {
        id: crypto.randomUUID(),
        name: params[0],
        slug: params[1],
        invite_code: params[2],
        quota_bytes: Number(params[3]),
        created_at: new Date().toISOString(),
      };
      state.tenants.push(row);
      return { rows: [row] };
    }
    if (/^SELECT id, name, slug, invite_code, quota_bytes FROM tenants WHERE invite_code = \$1/i.test(sql)) {
      return { rows: state.tenants.filter((t) => t.invite_code === params[0]) };
    }
    if (/^SELECT id, name, quota_bytes FROM tenants WHERE id = \$1/i.test(sql)) {
      return { rows: state.tenants.filter((t) => t.id === params[0]) };
    }
    if (/^SELECT invite_code FROM tenants WHERE id = \$1/i.test(sql)) {
      return { rows: state.tenants.filter((t) => t.id === params[0]).map((t) => ({ invite_code: t.invite_code })) };
    }
    if (/^UPDATE tenants SET invite_code = \$1 WHERE id = \$2/i.test(sql)) {
      const t = state.tenants.find((x) => x.id === params[1]);
      if (t) t.invite_code = params[0];
      return { rows: [] };
    }
    if (/^INSERT INTO users /i.test(sql)) {
      const role = /'owner'/.test(sql) ? 'owner' : 'member';
      const row = {
        id: crypto.randomUUID(),
        tenant_id: params[0],
        full_name: params[1],
        email: params[2],
        password_hash: params[3],
        role,
        created_at: new Date().toISOString(),
      };
      state.users.push(row);
      return { rows: [row] };
    }
    if (/FROM users u JOIN tenants t ON t\.id = u\.tenant_id WHERE u\.email = \$1/i.test(sql)) {
      const u = state.users.find((x) => x.email === params[0]);
      if (!u) return { rows: [] };
      const t = state.tenants.find((x) => x.id === u.tenant_id);
      return {
        rows: [{
          ...u,
          tenant_name: t.name,
          tenant_slug: t.slug,
          invite_code: t.invite_code,
          quota_bytes: t.quota_bytes,
        }],
      };
    }
    if (/FROM users u JOIN tenants t ON t\.id = u\.tenant_id WHERE u\.id = \$1 AND u\.tenant_id = \$2/i.test(sql)) {
      const u = state.users.find((x) => x.id === params[0] && x.tenant_id === params[1]);
      if (!u) return { rows: [] };
      const t = state.tenants.find((x) => x.id === u.tenant_id);
      return {
        rows: [{
          ...u,
          tenant_name: t.name,
          tenant_slug: t.slug,
          invite_code: t.invite_code,
          quota_bytes: t.quota_bytes,
        }],
      };
    }
    if (/SELECT id, full_name, email, role, created_at FROM users WHERE tenant_id = \$1/i.test(sql)) {
      return {
        rows: state.users
          .filter((u) => u.tenant_id === params[0])
          .sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : 0)),
      };
    }
    if (/SUM\(size_bytes\).*FROM storage_objects WHERE tenant_id = \$1 AND ref_count > 0/i.test(sql)) {
      const rows = state.storage_objects.filter((o) => o.tenant_id === params[0] && o.ref_count > 0);
      return {
        rows: [{
          used_bytes: rows.reduce((sum, o) => sum + Number(o.size_bytes), 0),
          object_count: rows.length,
        }],
      };
    }
    if (/SUM\(size_bytes\).*FROM file_versions WHERE tenant_id = \$1/i.test(sql)) {
      const rows = state.file_versions.filter((v) => v.tenant_id === params[0]);
      return {
        rows: [{
          logical_bytes: rows.reduce((sum, v) => sum + Number(v.size_bytes), 0),
          version_count: rows.length,
        }],
      };
    }
    if (/SELECT COUNT\(\*\)::INT AS file_count FROM files WHERE tenant_id = \$1/i.test(sql)) {
      return { rows: [{ file_count: state.files.filter((f) => f.tenant_id === params[0]).length }] };
    }
    if (/FROM storage_objects WHERE tenant_id = \$1 AND content_hash = \$2/i.test(sql)) {
      return {
        rows: state.storage_objects.filter(
          (o) => o.tenant_id === params[0] && o.content_hash === params[1]
        ),
      };
    }
    if (/^INSERT INTO storage_objects /i.test(sql)) {
      const row = {
        id: crypto.randomUUID(),
        tenant_id: params[0],
        content_hash: params[1],
        object_key: params[2],
        size_bytes: Number(params[3]),
        mime_type: params[4],
        ref_count: 1,
        created_at: new Date().toISOString(),
      };
      state.storage_objects.push(row);
      return { rows: [{ id: row.id }] };
    }
    if (/^UPDATE storage_objects SET ref_count = ref_count \+ 1 WHERE id = \$1/i.test(sql)) {
      const obj = state.storage_objects.find((o) => o.id === params[0]);
      if (obj) obj.ref_count += 1;
      return { rows: [] };
    }
    if (/^UPDATE storage_objects SET ref_count = ref_count - 1 WHERE id = \$1/i.test(sql)) {
      const obj = state.storage_objects.find((o) => o.id === params[0]);
      if (!obj) return { rows: [] };
      obj.ref_count -= 1;
      return { rows: [{ id: obj.id, object_key: obj.object_key, ref_count: obj.ref_count }] };
    }
    if (/^DELETE FROM storage_objects WHERE id = \$1/i.test(sql)) {
      state.storage_objects = state.storage_objects.filter((o) => o.id !== params[0]);
      return { rows: [] };
    }
    if (/SELECT id, latest_version_number FROM files WHERE tenant_id = \$1 AND normalized_name = \$2/i.test(sql)) {
      return {
        rows: state.files.filter((f) => f.tenant_id === params[0] && f.normalized_name === params[1]),
      };
    }
    if (/^INSERT INTO files /i.test(sql)) {
      const row = {
        id: crypto.randomUUID(),
        tenant_id: params[0],
        name: params[1],
        normalized_name: params[2],
        mime_type: params[3],
        extension: params[4],
        latest_version_number: 1,
        current_version_id: null,
        created_by: params[5],
        ai_summary: params[6],
        ai_tags: params[7] || [],
        ai_status: params[8],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      state.files.push(row);
      return { rows: [{ id: row.id }] };
    }
    if (/^INSERT INTO file_versions /i.test(sql)) {
      const isRestore = /restored_from_version/.test(sql);
      const row = {
        id: crypto.randomUUID(),
        file_id: params[0],
        tenant_id: params[1],
        storage_object_id: params[2],
        version_number: params[3],
        original_name: params[4],
        size_bytes: Number(params[5]),
        deduplicated: isRestore ? true : Boolean(params[6]),
        restored_from_version: isRestore ? params[6] : null,
        uploaded_by: params[7],
        created_at: new Date().toISOString(),
      };
      state.file_versions.push(row);
      return { rows: [row] };
    }
    if (/^UPDATE files SET latest_version_number = \$1, current_version_id = \$2, mime_type/i.test(sql)) {
      const f = state.files.find((x) => x.id === params[7]);
      if (f) {
        f.latest_version_number = params[0];
        f.current_version_id = params[1];
        f.mime_type = params[2];
        f.extension = params[3];
        if (params[4]) f.ai_summary = params[4];
        if (params[5]?.length) f.ai_tags = params[5];
        f.ai_status = params[6];
        f.updated_at = new Date().toISOString();
      }
      return { rows: [] };
    }
    if (/^UPDATE files SET latest_version_number = \$1, current_version_id = \$2, updated_at = NOW\(\) WHERE id = \$3/i.test(sql)) {
      const f = state.files.find((x) => x.id === params[2]);
      if (f) {
        f.latest_version_number = params[0];
        f.current_version_id = params[1];
        f.updated_at = new Date().toISOString();
      }
      return { rows: [] };
    }
    if (/SELECT id, storage_object_id, version_number FROM file_versions WHERE file_id = \$1 ORDER BY version_number DESC OFFSET \$2/i.test(sql)) {
      const rows = state.file_versions
        .filter((v) => v.file_id === params[0])
        .sort((a, b) => b.version_number - a.version_number)
        .slice(params[1]);
      return { rows };
    }
    if (/^DELETE FROM file_versions WHERE id = \$1/i.test(sql)) {
      state.file_versions = state.file_versions.filter((v) => v.id !== params[0]);
      return { rows: [] };
    }
    if (/FROM files f LEFT JOIN file_versions v ON v\.id = f\.current_version_id/i.test(sql)) {
      let rows = state.files.filter((f) => f.tenant_id === params[0]);
      if (params[1]) {
        const needle = params[1].replace(/%/g, '');
        rows = rows.filter((f) => f.name.toLowerCase().includes(needle));
      }
      return {
        rows: rows.map((f) => {
          const v = state.file_versions.find((x) => x.id === f.current_version_id);
          const u = state.users.find((x) => x.id === f.created_by);
          return {
            ...f,
            size_bytes: v?.size_bytes || 0,
            current_version_number: v?.version_number || f.latest_version_number,
            deduplicated: v?.deduplicated || false,
            restored_from_version: v?.restored_from_version || null,
            owner_name: u?.full_name || 'Member',
            version_count: state.file_versions.filter((x) => x.file_id === f.id).length,
          };
        }),
      };
    }
    if (/SELECT id, name, current_version_id FROM files WHERE id = \$1 AND tenant_id = \$2/i.test(sql)) {
      return { rows: state.files.filter((f) => f.id === params[0] && f.tenant_id === params[1]) };
    }
    if (/SELECT id, name, latest_version_number FROM files WHERE id = \$1 AND tenant_id = \$2/i.test(sql)) {
      return { rows: state.files.filter((f) => f.id === params[0] && f.tenant_id === params[1]) };
    }
    if (/SELECT id, name, created_by FROM files WHERE id = \$1 AND tenant_id = \$2/i.test(sql)) {
      return { rows: state.files.filter((f) => f.id === params[0] && f.tenant_id === params[1]) };
    }
    if (/FROM file_versions v LEFT JOIN users u ON u\.id = v\.uploaded_by WHERE v\.file_id = \$1 AND v\.tenant_id = \$2/i.test(sql)) {
      const rows = state.file_versions
        .filter((v) => v.file_id === params[0] && v.tenant_id === params[1])
        .sort((a, b) => b.version_number - a.version_number)
        .map((v) => ({
          ...v,
          uploaded_by_name: state.users.find((u) => u.id === v.uploaded_by)?.full_name || 'Member',
        }));
      return { rows };
    }
    if (/FROM file_versions WHERE id = \$1 AND file_id = \$2 AND tenant_id = \$3/i.test(sql)) {
      return {
        rows: state.file_versions.filter(
          (v) => v.id === params[0] && v.file_id === params[1] && v.tenant_id === params[2]
        ),
      };
    }
    if (/SELECT storage_object_id FROM file_versions WHERE file_id = \$1/i.test(sql)) {
      return {
        rows: state.file_versions
          .filter((v) => v.file_id === params[0])
          .map((v) => ({ storage_object_id: v.storage_object_id })),
      };
    }
    if (/^DELETE FROM files WHERE id = \$1/i.test(sql)) {
      const fileId = params[0];
      state.files = state.files.filter((f) => f.id !== fileId);
      state.file_versions = state.file_versions.filter((v) => v.file_id !== fileId);
      state.share_links = state.share_links.filter((s) => s.file_id !== fileId);
      return { rows: [] };
    }
    if (/FROM files f JOIN file_versions v ON/i.test(sql)) {
      const f = state.files.find((x) => x.id === params[0] && x.tenant_id === params[1]);
      if (!f) return { rows: [] };
      const v = params[2]
        ? state.file_versions.find((x) => x.file_id === f.id && x.id === params[2])
        : state.file_versions.find((x) => x.id === f.current_version_id);
      if (!v) return { rows: [] };
      const so = state.storage_objects.find((x) => x.id === v.storage_object_id);
      if (!so) return { rows: [] };
      return {
        rows: [{
          id: f.id,
          name: f.name,
          mime_type: f.mime_type,
          extension: f.extension,
          version_number: v.version_number,
          object_key: so.object_key,
        }],
      };
    }
    if (/^INSERT INTO share_links /i.test(sql)) {
      const row = {
        id: crypto.randomUUID(),
        token: params[0],
        file_id: params[1],
        file_version_id: params[2],
        tenant_id: params[3],
        created_by: params[4],
        expires_at: params[5],
        download_count: 0,
        created_at: new Date().toISOString(),
      };
      state.share_links.push(row);
      return { rows: [row] };
    }
    if (/FROM share_links sl JOIN files f ON/i.test(sql)) {
      const sl = state.share_links.find((s) => s.token === params[0]);
      if (!sl) return { rows: [] };
      const f = state.files.find((x) => x.id === sl.file_id);
      const v = state.file_versions.find((x) => x.id === sl.file_version_id);
      const so = v ? state.storage_objects.find((x) => x.id === v.storage_object_id) : null;
      if (!f || !v || !so) return { rows: [] };
      return {
        rows: [{
          id: sl.id,
          tenant_id: sl.tenant_id,
          file_id: sl.file_id,
          expires_at: sl.expires_at,
          file_name: f.name,
          mime_type: f.mime_type,
          version_number: v.version_number,
          object_key: so.object_key,
        }],
      };
    }
    if (/^UPDATE share_links SET download_count = download_count \+ 1 WHERE id = \$1/i.test(sql)) {
      const sl = state.share_links.find((s) => s.id === params[0]);
      if (sl) sl.download_count += 1;
      return { rows: [] };
    }
    if (/^INSERT INTO activity_logs /i.test(sql)) {
      state.activity_logs.unshift({
        id: crypto.randomUUID(),
        tenant_id: params[0],
        user_id: params[1],
        actor_name: params[2],
        action: params[3],
        file_id: params[4],
        file_name: params[5],
        details: params[6],
        created_at: new Date().toISOString(),
      });
      return { rows: [] };
    }
    if (/FROM activity_logs WHERE tenant_id = \$1/i.test(sql)) {
      let rows = state.activity_logs.filter((a) => a.tenant_id === params[0]);
      if (params[1]) rows = rows.filter((a) => a.action === params[1]);
      return { rows };
    }
    if (/^INSERT INTO usage_snapshots /i.test(sql)) {
      state.usage_snapshots.push({
        id: crypto.randomUUID(),
        tenant_id: params[0],
        used_bytes: Number(params[1]),
        logical_bytes: Number(params[2]),
        file_count: Number(params[3]),
        recorded_at: new Date().toISOString(),
      });
      return { rows: [] };
    }
    if (/FROM usage_snapshots WHERE tenant_id = \$1/i.test(sql)) {
      return { rows: state.usage_snapshots.filter((s) => s.tenant_id === params[0]) };
    }

    throw new Error(`Unhandled test SQL: ${sql}`);
  }

  return {
    state,
    async query(sql, params) {
      return runQuery(sql, params);
    },
    async connect() {
      return {
        async query(sql, params) {
          return runQuery(sql, params);
        },
        release() {},
      };
    },
  };
}

async function startTestServer() {
  const pool = createFakePool();
  const storage = createInMemoryStorage();
  const app = createApp({ pool, storage, corsOrigins: ['*'] });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    pool,
    storage,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function uploadForm(baseUrl, token, filename, buffer, mimeType) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), filename);
  const res = await fetch(`${baseUrl}/api/files`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = await res.json();
  return { status: res.status, body };
}

test('System parameters match Page 1 specification exactly', () => {
  assert.equal(SYSTEM_PARAMS.QUOTA_BYTES, 15 * 1024 * 1024);
  assert.equal(SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES, 10);
  assert.equal(SYSTEM_PARAMS.MAX_VERSIONS_KEPT, 3);
  assert.deepEqual(
    [...SYSTEM_PARAMS.ALLOWED_EXTENSIONS],
    ['pdf', 'png', 'jpg', 'jpeg', 'docx']
  );
});

test('File validation allows PDF/PNG/JPG/DOCX and rejects disguised or disallowed types', () => {
  assert.equal(
    validateUploadedFile({ originalname: 'a.pdf', mimetype: 'application/pdf', buffer: makePdf() }).valid,
    true
  );
  assert.equal(
    validateUploadedFile({ originalname: 'b.png', mimetype: 'image/png', buffer: makePng() }).valid,
    true
  );
  assert.equal(
    validateUploadedFile({ originalname: 'c.jpg', mimetype: 'image/jpeg', buffer: makeJpg() }).valid,
    true
  );
  assert.equal(
    validateUploadedFile({
      originalname: 'd.docx',
      mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: makeDocx(),
    }).valid,
    true
  );

  // Disallowed extension
  assert.equal(
    validateUploadedFile({ originalname: 'script.exe', mimetype: 'application/octet-stream', buffer: Buffer.from('MZ1234') }).valid,
    false
  );
  // Spoofed extension (text file renamed to .pdf)
  assert.equal(
    validateUploadedFile({ originalname: 'fake.pdf', mimetype: 'application/pdf', buffer: Buffer.from('not a pdf!') }).valid,
    false
  );
  assert.equal(formatMB(15 * 1024 * 1024), '15.00 MB');
  assert.equal(sha256Hex(Buffer.from('abc')).length, 64);
});

test('End-to-end multi-tenant vault: signup, isolation, quota, dedup, versioning, restore, share expiry, delete, activity log', async () => {
  const ctx = await startTestServer();
  try {
    // 1. Mandatory GET /health endpoint
    const healthRes = await fetch(`${ctx.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.problem, 3);
    assert.equal(typeof health.roll_no, 'string');
    assert.equal(typeof health.commit, 'string');

    // 2. Tenant A signup (owner)
    const regA = await fetch(`${ctx.baseUrl}/api/auth/register-tenant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tenantName: 'ABES Coding Club',
        fullName: 'Aarav Sharma',
        email: 'aarav@abes.ac.in',
        password: 'password123',
      }),
    });
    assert.equal(regA.status, 201);
    const tenantA = await regA.json();
    assert.equal(tenantA.user.role, 'owner');
    assert.ok(tenantA.tenant.inviteCode);

    // 3. Member joins Tenant A via invite code
    const joinA = await fetch(`${ctx.baseUrl}/api/auth/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteCode: tenantA.tenant.inviteCode,
        fullName: 'Diya Verma',
        email: 'diya@abes.ac.in',
        password: 'password123',
      }),
    });
    assert.equal(joinA.status, 201);
    const memberA = await joinA.json();
    assert.equal(memberA.user.role, 'member');
    assert.equal(memberA.tenant.inviteCode, null);

    // 4. Tenant B signup (different club)
    const regB = await fetch(`${ctx.baseUrl}/api/auth/register-tenant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tenantName: 'ABES Robotics Club',
        fullName: 'Kabir Mehta',
        email: 'kabir@abes.ac.in',
        password: 'password123',
      }),
    });
    assert.equal(regB.status, 201);
    const tenantB = await regB.json();

    // 5. Reject disallowed file type
    const badUpload = await uploadForm(
      ctx.baseUrl,
      tenantA.token,
      'notes.txt',
      Buffer.from('plain text'),
      'text/plain'
    );
    assert.equal(badUpload.status, 400);
    assert.match(badUpload.body.error, /not allowed/i);

    // 6. Upload v1 of report.pdf (2 MB)
    const twoMb = 2 * 1024 * 1024;
    const up1 = await uploadForm(
      ctx.baseUrl,
      tenantA.token,
      'report.pdf',
      makePdf('v1', twoMb),
      'application/pdf'
    );
    assert.equal(up1.status, 201);
    const fileId = up1.body.file.id;
    assert.equal(up1.body.file.currentVersionNumber, 1);
    assert.equal(up1.body.usage.usedBytes, twoMb);

    // 7. STRICT TENANT ISOLATION: Tenant B cannot view, download, preview, share, or delete Tenant A's file or read usage
    const bList = await fetch(`${ctx.baseUrl}/api/files`, {
      headers: { Authorization: `Bearer ${tenantB.token}` },
    });
    assert.equal((await bList.json()).files.length, 0);

    const bDownload = await fetch(`${ctx.baseUrl}/api/files/${fileId}/download`, {
      headers: { Authorization: `Bearer ${tenantB.token}` },
    });
    assert.equal(bDownload.status, 404);

    const bShare = await fetch(`${ctx.baseUrl}/api/files/${fileId}/share`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantB.token}` },
    });
    assert.equal(bShare.status, 404);

    const bUsage = await fetch(`${ctx.baseUrl}/api/tenants/${tenantA.tenant.id}/usage`, {
      headers: { Authorization: `Bearer ${tenantB.token}` },
    });
    assert.equal(bUsage.status, 403);

    // 8. BONUS DEDUPLICATION: upload identical content under a different name -> 0 extra bytes stored & billed
    const upDup = await uploadForm(
      ctx.baseUrl,
      memberA.token,
      'report-copy.pdf',
      makePdf('v1', twoMb),
      'application/pdf'
    );
    assert.equal(upDup.status, 201);
    assert.equal(upDup.body.file.deduplicated, true);
    assert.equal(upDup.body.usage.usedBytes, twoMb);
    assert.equal(upDup.body.usage.savedBytes, twoMb);
    assert.equal(ctx.storage.objects.size, 1);

    // 9. VERSIONING (keep latest 3, auto-prune older versions)
    const up2 = await uploadForm(ctx.baseUrl, tenantA.token, 'report.pdf', makePdf('v2', twoMb), 'application/pdf');
    const up3 = await uploadForm(ctx.baseUrl, tenantA.token, 'report.pdf', makePdf('v3', twoMb), 'application/pdf');
    const up4 = await uploadForm(ctx.baseUrl, tenantA.token, 'report.pdf', makePdf('v4', twoMb), 'application/pdf');
    assert.equal(up2.body.file.currentVersionNumber, 2);
    assert.equal(up3.body.file.currentVersionNumber, 3);
    assert.equal(up4.body.file.currentVersionNumber, 4);
    assert.deepEqual(up4.body.file.prunedVersions, [1]);

    const versRes = await fetch(`${ctx.baseUrl}/api/files/${fileId}/versions`, {
      headers: { Authorization: `Bearer ${tenantA.token}` },
    });
    const vers = await versRes.json();
    assert.equal(vers.versions.length, 3);
    assert.deepEqual(vers.versions.map((v) => v.versionNumber), [4, 3, 2]);

    // 10. RESTORE older version (v2 -> becomes v5, prunes v2, still 3 versions kept)
    const v2 = vers.versions.find((v) => v.versionNumber === 2);
    const restoreRes = await fetch(`${ctx.baseUrl}/api/files/${fileId}/restore`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tenantA.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ versionId: v2.id }),
    });
    assert.equal(restoreRes.status, 200);
    const restoreBody = await restoreRes.json();
    assert.equal(restoreBody.restoredVersionNumber, 5);
    assert.equal(restoreBody.restoredFromVersion, 2);

    // 11. QUOTA REJECTION with exact numbers
    const hugeUpload = await uploadForm(
      ctx.baseUrl,
      tenantA.token,
      'huge.pdf',
      makePdf('huge', 10 * 1024 * 1024),
      'application/pdf'
    );
    assert.equal(hugeUpload.status, 413);
    assert.match(hugeUpload.body.error, /10\.00 MB/);
    assert.match(hugeUpload.body.error, /15\.00 MB/);

    // 12. EXPIRING SHARE LINK: works while valid, returns HTTP 410 after expiry
    const shareRes = await fetch(`${ctx.baseUrl}/api/files/${fileId}/share`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tenantA.token}` },
    });
    assert.equal(shareRes.status, 201);
    const share = await shareRes.json();
    assert.equal(share.expiresInMinutes, 10);

    const liveDownload = await fetch(`${ctx.baseUrl}/s/${share.token}`);
    assert.equal(liveDownload.status, 200);
    const liveBytes = Buffer.from(await liveDownload.arrayBuffer());
    assert.ok(liveBytes.subarray(0, 5).toString('ascii') === '%PDF-');

    // Force-expire the share link in DB and verify HTTP 410
    ctx.pool.state.share_links[0].expires_at = new Date(Date.now() - 60_000);
    const expiredDownload = await fetch(`${ctx.baseUrl}/s/${share.token}`);
    assert.equal(expiredDownload.status, 410);
    assert.match((await expiredDownload.json()).error, /expired/i);

    // 13. DELETE frees quota & removes unreferenced blobs from cloud object storage immediately
    const delReport = await fetch(`${ctx.baseUrl}/api/files/${fileId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tenantA.token}` },
    });
    assert.equal(delReport.status, 200);
    const delCopy = await fetch(`${ctx.baseUrl}/api/files/${upDup.body.file.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tenantA.token}` },
    });
    assert.equal(delCopy.status, 200);
    const finalUsage = (await delCopy.json()).usage;
    assert.equal(finalUsage.usedBytes, 0);
    assert.equal(finalUsage.remainingBytes, 15 * 1024 * 1024);
    assert.equal(ctx.storage.objects.size, 0);

    // 14. Activity log contains upload, download, share, restore, delete
    const actRes = await fetch(`${ctx.baseUrl}/api/tenants/${tenantA.tenant.id}/activity`, {
      headers: { Authorization: `Bearer ${tenantA.token}` },
    });
    const actions = new Set((await actRes.json()).events.map((e) => e.action));
    for (const required of ['upload', 'download', 'share', 'restore', 'delete', 'join']) {
      assert.ok(actions.has(required), `Missing activity log action: ${required}`);
    }

    // 15. Usage history snapshots exist for bonus chart
    const histRes = await fetch(`${ctx.baseUrl}/api/tenants/${tenantA.tenant.id}/usage/history`, {
      headers: { Authorization: `Bearer ${tenantA.token}` },
    });
    const hist = await histRes.json();
    assert.ok(hist.points.length >= 5);
  } finally {
    await ctx.close();
  }
});
