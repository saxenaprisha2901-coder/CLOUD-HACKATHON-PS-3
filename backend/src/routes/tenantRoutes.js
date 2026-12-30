import { Router } from 'express';
import { requireAuth, requireOwner, requireSameTenant } from '../auth.js';
import { generateInviteCode } from '../utils/hash.js';
import { getTenantUsage, logActivity } from '../services/tenantStats.js';

export function createTenantRouter(pool) {
  const router = Router();

  router.use(requireAuth);

  /**
   * GET /api/tenants/:id/usage
   * Enforces strict tenant isolation: users can ONLY read their own tenant's usage.
   */
  router.get('/:id/usage', requireSameTenant, async (req, res, next) => {
    try {
      const usage = await getTenantUsage(pool, req.user.tenantId);
      if (!usage) {
        return res.status(404).json({ error: 'Tenant not found.' });
      }
      return res.status(200).json(usage);
    } catch (err) {
      return next(err);
    }
  });

  /**
   * GET /api/tenants/:id/usage/history
   * BONUS: Time-series storage snapshots for the per-tenant usage chart.
   */
  router.get('/:id/usage/history', requireSameTenant, async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT used_bytes, logical_bytes, file_count, recorded_at
         FROM usage_snapshots
         WHERE tenant_id = $1
         ORDER BY recorded_at ASC
         LIMIT 200`,
        [req.user.tenantId]
      );

      return res.status(200).json({
        points: result.rows.map((row) => ({
          usedBytes: Number(row.used_bytes),
          logicalBytes: Number(row.logical_bytes),
          fileCount: row.file_count,
          recordedAt: row.recorded_at,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * GET /api/tenants/:id/activity
   * Per-tenant audit log: upload, download, share, restore, delete, join.
   */
  router.get('/:id/activity', requireSameTenant, async (req, res, next) => {
    try {
      const actionFilter = String(req.query.action || '').trim().toLowerCase();
      const allowedActions = new Set([
        'upload', 'download', 'share', 'restore', 'delete', 'join', 'invite_rotate',
      ]);

      const params = [req.user.tenantId];
      let filterSql = '';
      if (actionFilter && allowedActions.has(actionFilter)) {
        params.push(actionFilter);
        filterSql = ' AND action = $2';
      }

      const result = await pool.query(
        `SELECT id, actor_name, action, file_id, file_name, details, created_at
         FROM activity_logs
         WHERE tenant_id = $1${filterSql}
         ORDER BY created_at DESC
         LIMIT 150`,
        params
      );

      return res.status(200).json({
        events: result.rows.map((row) => ({
          id: row.id,
          actorName: row.actor_name,
          action: row.action,
          fileId: row.file_id,
          fileName: row.file_name,
          details: row.details,
          createdAt: row.created_at,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * GET /api/tenants/:id/members
   */
  router.get('/:id/members', requireSameTenant, async (req, res, next) => {
    try {
      const tenantRes = await pool.query(
        'SELECT invite_code FROM tenants WHERE id = $1',
        [req.user.tenantId]
      );
      const membersRes = await pool.query(
        `SELECT id, full_name, email, role, created_at
         FROM users
         WHERE tenant_id = $1
         ORDER BY CASE WHEN role = 'owner' THEN 0 ELSE 1 END, created_at ASC`,
        [req.user.tenantId]
      );

      return res.status(200).json({
        inviteCode:
          req.user.role === 'owner' ? tenantRes.rows[0]?.invite_code || null : null,
        members: membersRes.rows.map((m) => ({
          id: m.id,
          fullName: m.full_name,
          email: m.email,
          role: m.role,
          createdAt: m.created_at,
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  /**
   * POST /api/tenants/:id/invite/rotate
   * Owner-only: regenerates the tenant's invite code.
   */
  router.post(
    '/:id/invite/rotate',
    requireSameTenant,
    requireOwner,
    async (req, res, next) => {
      try {
        const nextCode = generateInviteCode(8);
        await pool.query('UPDATE tenants SET invite_code = $1 WHERE id = $2', [
          nextCode,
          req.user.tenantId,
        ]);

        await logActivity(pool, {
          tenantId: req.user.tenantId,
          userId: req.user.id,
          actorName: req.user.fullName,
          action: 'invite_rotate',
          details: 'Rotated tenant invite code',
        });

        return res.status(200).json({ inviteCode: nextCode });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
