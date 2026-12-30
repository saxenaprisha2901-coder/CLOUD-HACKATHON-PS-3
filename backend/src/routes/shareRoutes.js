import { Router } from 'express';
import { SYSTEM_PARAMS } from '../config.js';
import { logActivity } from '../services/tenantStats.js';

/**
 * Public expiring share-link resolver: GET /s/:token
 * - Valid link: streams file directly from cloud object storage and logs download
 * - Expired link: returns HTTP 410 Gone with a clear human-readable message
 * - Unknown link: returns HTTP 404 Not Found
 */
export function createShareRouter(pool, storage) {
  const router = Router();

  router.get('/:token', async (req, res, next) => {
    try {
      const token = String(req.params.token || '').trim();
      if (!token) {
        return res.status(404).json({ error: 'Share link not found.' });
      }

      const result = await pool.query(
        `SELECT sl.id, sl.tenant_id, sl.file_id, sl.expires_at,
                f.name AS file_name, f.mime_type,
                v.version_number, so.object_key
         FROM share_links sl
         JOIN files f ON f.id = sl.file_id
         JOIN file_versions v ON v.id = sl.file_version_id
         JOIN storage_objects so ON so.id = v.storage_object_id
         WHERE sl.token = $1`,
        [token]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({
          error: 'This share link is invalid or the file was deleted.',
        });
      }

      const link = result.rows[0];
      const expiresAt = new Date(link.expires_at);

      if (Date.now() > expiresAt.getTime()) {
        return res.status(410).json({
          error: `This share link has expired (expired at ${expiresAt.toISOString()}). Share links remain valid for ${SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES} minutes.`,
          expiredAt: expiresAt.toISOString(),
        });
      }

      const buffer = await storage.getObjectBuffer(link.object_key);

      await pool.query(
        'UPDATE share_links SET download_count = download_count + 1 WHERE id = $1',
        [link.id]
      );

      await logActivity(pool, {
        tenantId: link.tenant_id,
        userId: null,
        actorName: 'Share link visitor',
        action: 'download',
        fileId: link.file_id,
        fileName: link.file_name,
        details: `Downloaded v${link.version_number} via expiring share link`,
      });

      res.setHeader('Content-Type', link.mime_type);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${link.file_name.replace(/"/g, '')}"`
      );
      res.setHeader('Content-Length', buffer.length);
      return res.send(buffer);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
