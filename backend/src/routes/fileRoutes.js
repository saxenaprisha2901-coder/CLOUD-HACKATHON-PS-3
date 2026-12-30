import { Router } from 'express';
import multer from 'multer';
import { SYSTEM_PARAMS } from '../config.js';
import { withTransaction } from '../db.js';
import { requireAuth } from '../auth.js';
import { validateUploadedFile } from '../utils/fileValidation.js';
import { generateShareToken, sha256Hex } from '../utils/hash.js';
import { formatMB, normalizeFilename, sanitizeFilename } from '../utils/format.js';
import { analyzePdfOptional } from '../ai.js';
import {
  getTenantUsage,
  logActivity,
  recordUsageSnapshot,
} from '../services/tenantStats.js';

/**
 * Multer uses memoryStorage() exclusively — files are NEVER written to the
 * server's local disk. Buffers go directly to real cloud object storage.
 * Hard cap slightly above quota (25 MB) so quota rejections return exact numbers
 * from our own handler instead of a generic Multer error for normal over-quota uploads.
 */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: Math.max(SYSTEM_PARAMS.QUOTA_BYTES + 10 * 1024 * 1024, 25 * 1024 * 1024),
  },
});

function buildShareUrl(req, token) {
  const configuredPublicBase = process.env.PUBLIC_BACKEND_URL;
  if (configuredPublicBase && configuredPublicBase.trim()) {
    return `${configuredPublicBase.replace(/\/+$/, '')}/s/${token}`;
  }
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .toString()
    .split(',')[0]
    .trim();
  return `${proto}://${req.get('host')}/s/${token}`;
}

export function createFileRouter(pool, storage) {
  const router = Router();

  // Every endpoint in /api/files requires authentication
  router.use(requireAuth);

  /**
   * GET /api/files
   * Lists only the authenticated tenant's files (strict tenant isolation).
   */
  router.get('/', async (req, res, next) => {
    try {
      const search = String(req.query.q || '').trim().toLowerCase();
      const params = [req.user.tenantId];
      let filterSql = '';

      if (search) {
        params.push(`%${search}%`);
        filterSql = ' AND LOWER(f.name) LIKE $2';
      }

      const result = await pool.query(
        `SELECT f.id, f.name, f.mime_type, f.extension, f.latest_version_number,
                f.current_version_id, f.created_by, f.ai_summary, f.ai_tags, f.ai_status,
                f.created_at, f.updated_at,
                v.size_bytes, v.version_number AS current_version_number,
                v.deduplicated, v.restored_from_version,
                u.full_name AS owner_name,
                (SELECT COUNT(*)::INT FROM file_versions fv WHERE fv.file_id = f.id) AS version_count
         FROM files f
         LEFT JOIN file_versions v ON v.id = f.current_version_id
         LEFT JOIN users u ON u.id = f.created_by
         WHERE f.tenant_id = $1${filterSql}
         ORDER BY f.updated_at DESC`,
        params
      );

      return res.status(200).json({
        files: result.rows.map((row) => ({
          id: row.id,
          name: row.name,
          mimeType: row.mime_type,
          extension: row.extension,
          sizeBytes: Number(row.size_bytes || 0),
          currentVersionNumber: row.current_version_number || row.latest_version_number,
          versionCount: row.version_count,
          deduplicated: Boolean(row.deduplicated),
          restoredFromVersion: row.restored_from_version,
          uploadedById: row.created_by,
          uploadedByName: row.owner_name || 'Member',
          aiSummary: row.ai_summary,
          aiTags: row.ai_tags || [],
          aiStatus: row.ai_status,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * POST /api/files
   * Uploads a file straight to cloud object storage:
   * - Validates extension, MIME, and magic bytes (PDF, PNG, JPG, DOCX only)
   * - Content-hash deduplication per tenant (stored once, counted once)
   * - Enforces exact 15 MB tenant quota with detailed rejection numbers
   * - Uploading an existing filename creates a new version (max 3 kept; older auto-deleted)
   * - Optional AI tags/summary for PDFs via card-free Hugging Face API
   */
  router.post('/', upload.single('file'), async (req, res, next) => {
    try {
      const validation = validateUploadedFile(req.file);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }

      const tenantId = req.user.tenantId;
      const safeName = sanitizeFilename(req.file.originalname);
      const normalized = normalizeFilename(safeName);
      const sizeBytes = req.file.buffer.length;
      const contentHash = sha256Hex(req.file.buffer);

      // Step 1: Check if an identical object already exists in THIS tenant (deduplication)
      const existingObjectRes = await pool.query(
        'SELECT id, object_key, size_bytes FROM storage_objects WHERE tenant_id = $1 AND content_hash = $2',
        [tenantId, contentHash]
      );
      const isDuplicate = existingObjectRes.rows.length > 0;

      // Step 2: Quota check using exact numbers BEFORE uploading to cloud storage
      const usageBefore = await getTenantUsage(pool, tenantId);
      const additionalBytes = isDuplicate ? 0 : sizeBytes;
      if (usageBefore.usedBytes + additionalBytes > usageBefore.quotaBytes) {
        return res.status(413).json({
          error: `Upload rejected: "${safeName}" (${formatMB(sizeBytes)}) exceeds your remaining quota of ${formatMB(usageBefore.remainingBytes)} (${formatMB(usageBefore.usedBytes)} used of ${formatMB(usageBefore.quotaBytes)}). Delete a file or older version to free space.`,
          details: {
            fileSizeBytes: sizeBytes,
            usedBytes: usageBefore.usedBytes,
            remainingBytes: usageBefore.remainingBytes,
            quotaBytes: usageBefore.quotaBytes,
          },
        });
      }

      // Step 3: If new content, upload buffer directly to cloud object storage (NO local disk!)
      let uploadedObjectKey = null;
      if (!isDuplicate) {
        const objectKey = `${tenantId}/${contentHash}.${validation.extension}`;
        await storage.putObject({
          objectKey,
          buffer: req.file.buffer,
          mimeType: validation.mimeType,
        });
        uploadedObjectKey = objectKey;
      }

      // Optional AI bonus for PDFs (runs only if HF_API_TOKEN is configured; never blocks upload on failure)
      const aiResult =
        validation.extension === 'pdf'
          ? await analyzePdfOptional({ buffer: req.file.buffer, filename: safeName })
          : { status: 'skipped', summary: null, tags: [] };

      const objectsToDeleteFromCloud = [];
      let txResult;

      try {
        txResult = await withTransaction(pool, async (client) => {
          // Lock tenant row to keep concurrent quota checks consistent
          await client.query('SELECT id FROM tenants WHERE id = $1 FOR UPDATE', [tenantId]);

          // Upsert or fetch storage_object inside transaction
          let storageObjectId;
          let deduplicated = false;
          const checkObj = await client.query(
            'SELECT id, ref_count FROM storage_objects WHERE tenant_id = $1 AND content_hash = $2 FOR UPDATE',
            [tenantId, contentHash]
          );

          if (checkObj.rows.length > 0) {
            storageObjectId = checkObj.rows[0].id;
            deduplicated = checkObj.rows[0].ref_count > 0;
            await client.query(
              'UPDATE storage_objects SET ref_count = ref_count + 1 WHERE id = $1',
              [storageObjectId]
            );
          } else {
            const objKey = uploadedObjectKey || `${tenantId}/${contentHash}.${validation.extension}`;
            const insObj = await client.query(
              `INSERT INTO storage_objects (tenant_id, content_hash, object_key, size_bytes, mime_type, ref_count)
               VALUES ($1, $2, $3, $4, $5, 1)
               RETURNING id`,
              [tenantId, contentHash, objKey, sizeBytes, validation.mimeType]
            );
            storageObjectId = insObj.rows[0].id;
          }

          // Check if logical file with same name already exists in this tenant (versioning!)
          const existingFileRes = await client.query(
            'SELECT id, latest_version_number FROM files WHERE tenant_id = $1 AND normalized_name = $2 FOR UPDATE',
            [tenantId, normalized]
          );

          let fileId;
          let versionNumber;
          let isNewVersion = false;

          if (existingFileRes.rows.length > 0) {
            isNewVersion = true;
            fileId = existingFileRes.rows[0].id;
            versionNumber = existingFileRes.rows[0].latest_version_number + 1;
          } else {
            versionNumber = 1;
            const insFile = await client.query(
              `INSERT INTO files (tenant_id, name, normalized_name, mime_type, extension, latest_version_number, created_by, ai_summary, ai_tags, ai_status)
               VALUES ($1, $2, $3, $4, $5, 1, $6, $7, $8, $9)
               RETURNING id`,
              [
                tenantId,
                safeName,
                normalized,
                validation.mimeType,
                validation.extension,
                req.user.id,
                aiResult.summary,
                aiResult.tags,
                aiResult.status,
              ]
            );
            fileId = insFile.rows[0].id;
          }

          // Create the new version row
          const versionRes = await client.query(
            `INSERT INTO file_versions (file_id, tenant_id, storage_object_id, version_number, original_name, size_bytes, deduplicated, uploaded_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id, version_number, size_bytes, deduplicated, created_at`,
            [
              fileId,
              tenantId,
              storageObjectId,
              versionNumber,
              safeName,
              sizeBytes,
              deduplicated,
              req.user.id,
            ]
          );
          const version = versionRes.rows[0];

          // Update logical file pointer
          await client.query(
            `UPDATE files
             SET latest_version_number = $1,
                 current_version_id = $2,
                 mime_type = $3,
                 extension = $4,
                 ai_summary = COALESCE($5, ai_summary),
                 ai_tags = CASE WHEN cardinality($6::text[]) > 0 THEN $6::text[] ELSE ai_tags END,
                 ai_status = $7,
                 updated_at = NOW()
             WHERE id = $8`,
            [
              versionNumber,
              version.id,
              validation.mimeType,
              validation.extension,
              aiResult.summary,
              aiResult.tags,
              aiResult.status,
              fileId,
            ]
          );

          // Enforce MAX_VERSIONS_KEPT (3): automatically prune older versions
          const oldVersionsRes = await client.query(
            `SELECT id, storage_object_id, version_number
             FROM file_versions
             WHERE file_id = $1
             ORDER BY version_number DESC
             OFFSET $2`,
            [fileId, SYSTEM_PARAMS.MAX_VERSIONS_KEPT]
          );

          const prunedVersions = [];
          for (const oldVer of oldVersionsRes.rows) {
            await client.query('DELETE FROM file_versions WHERE id = $1', [oldVer.id]);
            const decRes = await client.query(
              `UPDATE storage_objects
               SET ref_count = ref_count - 1
               WHERE id = $1
               RETURNING id, object_key, ref_count`,
              [oldVer.storage_object_id]
            );
            if (decRes.rows[0] && decRes.rows[0].ref_count <= 0) {
              objectsToDeleteFromCloud.push(decRes.rows[0].object_key);
              await client.query('DELETE FROM storage_objects WHERE id = $1', [
                decRes.rows[0].id,
              ]);
            }
            prunedVersions.push(oldVer.version_number);
          }

          // Re-verify final quota state after pruning
          const usageAfter = await recordUsageSnapshot(client, tenantId);
          if (usageAfter.usedBytes > usageAfter.quotaBytes) {
            const err = new Error(
              `Upload rejected: exceeds your ${formatMB(usageAfter.quotaBytes)} tenant quota.`
            );
            err.status = 413;
            throw err;
          }

          const notes = [
            isNewVersion ? `New version v${versionNumber}` : 'Uploaded v1',
            formatMB(sizeBytes),
            deduplicated ? 'deduplicated (0 extra bytes billed)' : null,
            prunedVersions.length > 0
              ? `auto-deleted old version(s): ${prunedVersions.map((v) => `v${v}`).join(', ')}`
              : null,
          ]
            .filter(Boolean)
            .join(' · ');

          await logActivity(client, {
            tenantId,
            userId: req.user.id,
            actorName: req.user.fullName,
            action: 'upload',
            fileId,
            fileName: safeName,
            details: notes,
          });

          return {
            file: {
              id: fileId,
              name: safeName,
              extension: validation.extension,
              mimeType: validation.mimeType,
              sizeBytes,
              currentVersionNumber: version.version_number,
              isNewVersion,
              deduplicated,
              prunedVersions,
              aiSummary: aiResult.summary,
              aiTags: aiResult.tags,
              aiStatus: aiResult.status,
              createdAt: version.created_at,
            },
            usage: usageAfter,
          };
        });
      } catch (err) {
        // Compensating cleanup so orphaned blobs never linger in cloud storage
        if (uploadedObjectKey) {
          try {
            await storage.deleteObject(uploadedObjectKey);
          } catch {
            // Best-effort cleanup
          }
        }
        throw err;
      }

      // Remove unreferenced pruned blobs from cloud object storage
      for (const objectKey of objectsToDeleteFromCloud) {
        try {
          await storage.deleteObject(objectKey);
        } catch {
          // Non-fatal: row is already removed from quota calculation
        }
      }

      return res.status(201).json(txResult);
    } catch (err) {
      return next(err);
    }
  });

  /**
   * GET /api/files/:id/versions
   * Lists stored versions (up to latest 3) for a tenant's file.
   */
  router.get('/:id/versions', async (req, res, next) => {
    try {
      const fileRes = await pool.query(
        'SELECT id, name, current_version_id FROM files WHERE id = $1 AND tenant_id = $2',
        [req.params.id, req.user.tenantId]
      );
      if (fileRes.rows.length === 0) {
        return res.status(404).json({ error: 'File not found in your tenant workspace.' });
      }
      const file = fileRes.rows[0];

      const versionsRes = await pool.query(
        `SELECT v.id, v.version_number, v.original_name, v.size_bytes,
                v.deduplicated, v.restored_from_version, v.created_at,
                u.full_name AS uploaded_by_name
         FROM file_versions v
         LEFT JOIN users u ON u.id = v.uploaded_by
         WHERE v.file_id = $1 AND v.tenant_id = $2
         ORDER BY v.version_number DESC`,
        [file.id, req.user.tenantId]
      );

      return res.status(200).json({
        fileId: file.id,
        fileName: file.name,
        maxVersionsKept: SYSTEM_PARAMS.MAX_VERSIONS_KEPT,
        versions: versionsRes.rows.map((v) => ({
          id: v.id,
          versionNumber: v.version_number,
          originalName: v.original_name,
          sizeBytes: Number(v.size_bytes),
          deduplicated: Boolean(v.deduplicated),
          restoredFromVersion: v.restored_from_version,
          uploadedByName: v.uploaded_by_name || 'Member',
          isCurrent: v.id === file.current_version_id,
          createdAt: v.created_at,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * POST /api/files/:id/restore
   * Restores an older version as a new latest version (reuses its deduplicated storage_object).
   */
  router.post('/:id/restore', async (req, res, next) => {
    try {
      const versionId = String(req.body.versionId || '').trim();
      if (!versionId) {
        return res.status(400).json({ error: 'versionId is required.' });
      }

      const objectsToDeleteFromCloud = [];
      const result = await withTransaction(pool, async (client) => {
        const fileRes = await client.query(
          'SELECT id, name, latest_version_number FROM files WHERE id = $1 AND tenant_id = $2 FOR UPDATE',
          [req.params.id, req.user.tenantId]
        );
        if (fileRes.rows.length === 0) {
          const err = new Error('File not found in your tenant workspace.');
          err.status = 404;
          throw err;
        }
        const file = fileRes.rows[0];

        const targetRes = await client.query(
          `SELECT id, storage_object_id, version_number, original_name, size_bytes
           FROM file_versions
           WHERE id = $1 AND file_id = $2 AND tenant_id = $3`,
          [versionId, file.id, req.user.tenantId]
        );
        if (targetRes.rows.length === 0) {
          const err = new Error('Requested version was not found.');
          err.status = 404;
          throw err;
        }
        const target = targetRes.rows[0];
        const nextVersionNumber = file.latest_version_number + 1;

        await client.query(
          'UPDATE storage_objects SET ref_count = ref_count + 1 WHERE id = $1',
          [target.storage_object_id]
        );

        const newVerRes = await client.query(
          `INSERT INTO file_versions (file_id, tenant_id, storage_object_id, version_number, original_name, size_bytes, deduplicated, restored_from_version, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8)
           RETURNING id, version_number, created_at`,
          [
            file.id,
            req.user.tenantId,
            target.storage_object_id,
            nextVersionNumber,
            target.original_name,
            target.size_bytes,
            target.version_number,
            req.user.id,
          ]
        );
        const newVer = newVerRes.rows[0];

        await client.query(
          `UPDATE files
           SET latest_version_number = $1,
               current_version_id = $2,
               updated_at = NOW()
           WHERE id = $3`,
          [nextVersionNumber, newVer.id, file.id]
        );

        // Enforce MAX_VERSIONS_KEPT (3)
        const oldVersionsRes = await client.query(
          `SELECT id, storage_object_id, version_number
           FROM file_versions
           WHERE file_id = $1
           ORDER BY version_number DESC
           OFFSET $2`,
          [file.id, SYSTEM_PARAMS.MAX_VERSIONS_KEPT]
        );
        for (const oldVer of oldVersionsRes.rows) {
          await client.query('DELETE FROM file_versions WHERE id = $1', [oldVer.id]);
          const decRes = await client.query(
            `UPDATE storage_objects
             SET ref_count = ref_count - 1
             WHERE id = $1
             RETURNING id, object_key, ref_count`,
            [oldVer.storage_object_id]
          );
          if (decRes.rows[0] && decRes.rows[0].ref_count <= 0) {
            objectsToDeleteFromCloud.push(decRes.rows[0].object_key);
            await client.query('DELETE FROM storage_objects WHERE id = $1', [
              decRes.rows[0].id,
            ]);
          }
        }

        const usage = await recordUsageSnapshot(client, req.user.tenantId);

        await logActivity(client, {
          tenantId: req.user.tenantId,
          userId: req.user.id,
          actorName: req.user.fullName,
          action: 'restore',
          fileId: file.id,
          fileName: file.name,
          details: `Restored v${target.version_number} as v${nextVersionNumber}`,
        });

        return {
          fileId: file.id,
          restoredVersionNumber: nextVersionNumber,
          restoredFromVersion: target.version_number,
          usage,
        };
      });

      for (const objectKey of objectsToDeleteFromCloud) {
        try {
          await storage.deleteObject(objectKey);
        } catch {
          // Best-effort cleanup
        }
      }

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  /**
   * GET /api/files/:id/download (?versionId=...)
   * Streams file bytes from cloud object storage with strict tenant isolation.
   */
  router.get('/:id/download', async (req, res, next) => {
    try {
      const versionId = req.query.versionId ? String(req.query.versionId) : null;
      const query = versionId
        ? `SELECT f.id, f.name, f.mime_type, v.version_number, so.object_key
           FROM files f
           JOIN file_versions v ON v.file_id = f.id AND v.id = $3
           JOIN storage_objects so ON so.id = v.storage_object_id
           WHERE f.id = $1 AND f.tenant_id = $2`
        : `SELECT f.id, f.name, f.mime_type, v.version_number, so.object_key
           FROM files f
           JOIN file_versions v ON v.id = f.current_version_id
           JOIN storage_objects so ON so.id = v.storage_object_id
           WHERE f.id = $1 AND f.tenant_id = $2`;

      const params = versionId
        ? [req.params.id, req.user.tenantId, versionId]
        : [req.params.id, req.user.tenantId];

      const result = await pool.query(query, params);
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'File not found in your tenant workspace.' });
      }

      const row = result.rows[0];
      const buffer = await storage.getObjectBuffer(row.object_key);

      await logActivity(pool, {
        tenantId: req.user.tenantId,
        userId: req.user.id,
        actorName: req.user.fullName,
        action: 'download',
        fileId: row.id,
        fileName: row.name,
        details: `Downloaded v${row.version_number}`,
      });

      res.setHeader('Content-Type', row.mime_type);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${row.name.replace(/"/g, '')}"`
      );
      res.setHeader('Content-Length', buffer.length);
      return res.send(buffer);
    } catch (err) {
      return next(err);
    }
  });

  /**
   * GET /api/files/:id/preview
   * BONUS: Streams PDFs and images inline for in-browser preview.
   */
  router.get('/:id/preview', async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT f.id, f.name, f.mime_type, f.extension, so.object_key
         FROM files f
         JOIN file_versions v ON v.id = f.current_version_id
         JOIN storage_objects so ON so.id = v.storage_object_id
         WHERE f.id = $1 AND f.tenant_id = $2`,
        [req.params.id, req.user.tenantId]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'File not found in your tenant workspace.' });
      }

      const row = result.rows[0];
      if (!['pdf', 'png', 'jpg'].includes(row.extension)) {
        return res.status(400).json({
          error: 'In-browser preview is available for PDF, PNG, and JPG files only.',
        });
      }

      const buffer = await storage.getObjectBuffer(row.object_key);
      res.setHeader('Content-Type', row.mime_type);
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${row.name.replace(/"/g, '')}"`
      );
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('Content-Length', buffer.length);
      return res.send(buffer);
    } catch (err) {
      return next(err);
    }
  });

  /**
   * POST /api/files/:id/share
   * Creates an expiring share link valid for SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES (10 min).
   */
  router.post('/:id/share', async (req, res, next) => {
    try {
      const fileRes = await pool.query(
        `SELECT id, name, current_version_id
         FROM files
         WHERE id = $1 AND tenant_id = $2`,
        [req.params.id, req.user.tenantId]
      );
      if (fileRes.rows.length === 0) {
        return res.status(404).json({ error: 'File not found in your tenant workspace.' });
      }
      const file = fileRes.rows[0];

      const token = generateShareToken();
      const expiresAt = new Date(
        Date.now() + SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES * 60 * 1000
      );

      await pool.query(
        `INSERT INTO share_links (token, file_id, file_version_id, tenant_id, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [token, file.id, file.current_version_id, req.user.tenantId, req.user.id, expiresAt]
      );

      await logActivity(pool, {
        tenantId: req.user.tenantId,
        userId: req.user.id,
        actorName: req.user.fullName,
        action: 'share',
        fileId: file.id,
        fileName: file.name,
        details: `Created share link expiring in ${SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES} minutes`,
      });

      const shareUrl = buildShareUrl(req, token);
      return res.status(201).json({
        token,
        shareUrl,
        expiresAt: expiresAt.toISOString(),
        expiresInMinutes: SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES,
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * DELETE /api/files/:id
   * Deletes a logical file and all its versions, immediately decrementing ref_count
   * and removing unreferenced blobs from cloud object storage to free quota at once.
   */
  router.delete('/:id', async (req, res, next) => {
    try {
      const objectsToDeleteFromCloud = [];
      const result = await withTransaction(pool, async (client) => {
        const fileRes = await client.query(
          'SELECT id, name, created_by FROM files WHERE id = $1 AND tenant_id = $2 FOR UPDATE',
          [req.params.id, req.user.tenantId]
        );
        if (fileRes.rows.length === 0) {
          const err = new Error('File not found in your tenant workspace.');
          err.status = 404;
          throw err;
        }
        const file = fileRes.rows[0];

        // RBAC: Owners can delete any file; members can delete files they uploaded
        if (req.user.role !== 'owner' && file.created_by !== req.user.id) {
          const err = new Error(
            'Only the file uploader or a tenant owner can delete this file.'
          );
          err.status = 403;
          throw err;
        }

        const versionsRes = await client.query(
          'SELECT storage_object_id FROM file_versions WHERE file_id = $1',
          [file.id]
        );

        await client.query('DELETE FROM files WHERE id = $1', [file.id]);

        for (const v of versionsRes.rows) {
          const decRes = await client.query(
            `UPDATE storage_objects
             SET ref_count = ref_count - 1
             WHERE id = $1
             RETURNING id, object_key, ref_count`,
            [v.storage_object_id]
          );
          if (decRes.rows[0] && decRes.rows[0].ref_count <= 0) {
            objectsToDeleteFromCloud.push(decRes.rows[0].object_key);
            await client.query('DELETE FROM storage_objects WHERE id = $1', [
              decRes.rows[0].id,
            ]);
          }
        }

        const usage = await recordUsageSnapshot(client, req.user.tenantId);

        await logActivity(client, {
          tenantId: req.user.tenantId,
          userId: req.user.id,
          actorName: req.user.fullName,
          action: 'delete',
          fileId: file.id,
          fileName: file.name,
          details: `Deleted file and ${versionsRes.rows.length} version(s); quota freed immediately`,
        });

        return { deletedFileId: file.id, usage };
      });

      for (const objectKey of objectsToDeleteFromCloud) {
        try {
          await storage.deleteObject(objectKey);
        } catch {
          // Best-effort cleanup
        }
      }

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
