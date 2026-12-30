import { Router } from 'express';
import { SYSTEM_PARAMS } from '../config.js';
import { withTransaction } from '../db.js';
import { hashPassword, requireAuth, signToken, verifyPassword } from '../auth.js';
import { generateInviteCode, slugify } from '../utils/hash.js';
import { logActivity, recordUsageSnapshot } from '../services/tenantStats.js';

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

export function createAuthRouter(pool) {
  const router = Router();

  /**
   * POST /api/auth/register-tenant
   * Creates a new tenant (club/department) and its owner user.
   */
  router.post('/register-tenant', async (req, res, next) => {
    try {
      const tenantName = String(req.body.tenantName || '').trim();
      const fullName = String(req.body.fullName || '').trim();
      const email = String(req.body.email || '').trim().toLowerCase();
      const password = String(req.body.password || '');

      if (!tenantName || tenantName.length < 2) {
        return res.status(400).json({ error: 'Tenant (club/department) name must be at least 2 characters.' });
      }
      if (!fullName || fullName.length < 2) {
        return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }

      const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
      if (existing.rows.length > 0) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const passwordHash = await hashPassword(password);
      const baseSlug = slugify(tenantName);
      const uniqueSlug = `${baseSlug}-${generateInviteCode(4).toLowerCase()}`;
      const inviteCode = generateInviteCode(8);

      const result = await withTransaction(pool, async (client) => {
        const tenantRes = await client.query(
          `INSERT INTO tenants (name, slug, invite_code, quota_bytes)
           VALUES ($1, $2, $3, $4)
           RETURNING id, name, slug, invite_code, quota_bytes, created_at`,
          [tenantName, uniqueSlug, inviteCode, SYSTEM_PARAMS.QUOTA_BYTES]
        );
        const tenant = tenantRes.rows[0];

        const userRes = await client.query(
          `INSERT INTO users (tenant_id, full_name, email, password_hash, role)
           VALUES ($1, $2, $3, $4, 'owner')
           RETURNING id, tenant_id, full_name, email, role, created_at`,
          [tenant.id, fullName, email, passwordHash]
        );
        const user = userRes.rows[0];

        await logActivity(client, {
          tenantId: tenant.id,
          userId: user.id,
          actorName: user.full_name,
          action: 'join',
          details: `Created tenant "${tenant.name}" as owner`,
        });
        await recordUsageSnapshot(client, tenant.id);

        return { tenant, user };
      });

      const token = signToken(result.user);
      return res.status(201).json({
        token,
        user: {
          id: result.user.id,
          fullName: result.user.full_name,
          email: result.user.email,
          role: result.user.role,
          tenantId: result.user.tenant_id,
        },
        tenant: {
          id: result.tenant.id,
          name: result.tenant.name,
          slug: result.tenant.slug,
          inviteCode: result.tenant.invite_code,
          quotaBytes: Number(result.tenant.quota_bytes),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * POST /api/auth/join
   * Joins an existing tenant as a "member" using its invite code.
   */
  router.post('/join', async (req, res, next) => {
    try {
      const inviteCode = String(req.body.inviteCode || '').trim().toUpperCase();
      const fullName = String(req.body.fullName || '').trim();
      const email = String(req.body.email || '').trim().toLowerCase();
      const password = String(req.body.password || '');

      if (!inviteCode) {
        return res.status(400).json({ error: 'Invite code is required.' });
      }
      if (!fullName || fullName.length < 2) {
        return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please provide a valid email address.' });
      }
      if (password.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      }

      const tenantRes = await pool.query(
        'SELECT id, name, slug, invite_code, quota_bytes FROM tenants WHERE invite_code = $1',
        [inviteCode]
      );
      if (tenantRes.rows.length === 0) {
        return res.status(404).json({
          error: 'Invalid invite code. Check the code with your club or department owner.',
        });
      }
      const tenant = tenantRes.rows[0];

      const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
      if (existing.rows.length > 0) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const passwordHash = await hashPassword(password);

      const user = await withTransaction(pool, async (client) => {
        const userRes = await client.query(
          `INSERT INTO users (tenant_id, full_name, email, password_hash, role)
           VALUES ($1, $2, $3, $4, 'member')
           RETURNING id, tenant_id, full_name, email, role, created_at`,
          [tenant.id, fullName, email, passwordHash]
        );
        const created = userRes.rows[0];

        await logActivity(client, {
          tenantId: tenant.id,
          userId: created.id,
          actorName: created.full_name,
          action: 'join',
          details: 'Joined tenant as member via invite code',
        });

        return created;
      });

      const token = signToken(user);
      return res.status(201).json({
        token,
        user: {
          id: user.id,
          fullName: user.full_name,
          email: user.email,
          role: user.role,
          tenantId: user.tenant_id,
        },
        tenant: {
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          inviteCode: null, // Members do not manage the invite code
          quotaBytes: Number(tenant.quota_bytes),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * POST /api/auth/login
   */
  router.post('/login', async (req, res, next) => {
    try {
      const email = String(req.body.email || '').trim().toLowerCase();
      const password = String(req.body.password || '');

      if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required.' });
      }

      const userRes = await pool.query(
        `SELECT u.id, u.tenant_id, u.full_name, u.email, u.password_hash, u.role,
                t.name AS tenant_name, t.slug AS tenant_slug, t.invite_code, t.quota_bytes
         FROM users u
         JOIN tenants t ON t.id = u.tenant_id
         WHERE u.email = $1`,
        [email]
      );

      if (userRes.rows.length === 0) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const row = userRes.rows[0];
      const ok = await verifyPassword(password, row.password_hash);
      if (!ok) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const token = signToken(row);
      return res.status(200).json({
        token,
        user: {
          id: row.id,
          fullName: row.full_name,
          email: row.email,
          role: row.role,
          tenantId: row.tenant_id,
        },
        tenant: {
          id: row.tenant_id,
          name: row.tenant_name,
          slug: row.tenant_slug,
          inviteCode: row.role === 'owner' ? row.invite_code : null,
          quotaBytes: Number(row.quota_bytes),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * GET /api/auth/me
   */
  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT u.id, u.tenant_id, u.full_name, u.email, u.role,
                t.name AS tenant_name, t.slug AS tenant_slug, t.invite_code, t.quota_bytes
         FROM users u
         JOIN tenants t ON t.id = u.tenant_id
         WHERE u.id = $1 AND u.tenant_id = $2`,
        [req.user.id, req.user.tenantId]
      );

      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'Account no longer exists.' });
      }

      const row = result.rows[0];
      return res.status(200).json({
        user: {
          id: row.id,
          fullName: row.full_name,
          email: row.email,
          role: row.role,
          tenantId: row.tenant_id,
        },
        tenant: {
          id: row.tenant_id,
          name: row.tenant_name,
          slug: row.tenant_slug,
          inviteCode: row.role === 'owner' ? row.invite_code : null,
          quotaBytes: Number(row.quota_bytes),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
