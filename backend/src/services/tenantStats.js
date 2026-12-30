import { SYSTEM_PARAMS } from '../config.js';

/**
 * Compute authoritative storage usage for a tenant.
 * - usedBytes: actual deduplicated bytes stored in cloud object storage
 *              (sum of storage_objects with ref_count > 0)
 * - logicalBytes: total bytes across every stored version before deduplication
 * - savedBytes: logicalBytes - usedBytes (space saved by deduplication)
 */
export async function getTenantUsage(client, tenantId) {
  const tenantRes = await client.query(
    'SELECT id, name, quota_bytes FROM tenants WHERE id = $1',
    [tenantId]
  );
  if (tenantRes.rows.length === 0) return null;

  const quotaBytes = Number(tenantRes.rows[0].quota_bytes);

  const usedRes = await client.query(
    `SELECT COALESCE(SUM(size_bytes), 0)::BIGINT AS used_bytes,
            COUNT(*)::INT AS object_count
     FROM storage_objects
     WHERE tenant_id = $1 AND ref_count > 0`,
    [tenantId]
  );

  const logicalRes = await client.query(
    `SELECT COALESCE(SUM(size_bytes), 0)::BIGINT AS logical_bytes,
            COUNT(*)::INT AS version_count
     FROM file_versions
     WHERE tenant_id = $1`,
    [tenantId]
  );

  const fileRes = await client.query(
    'SELECT COUNT(*)::INT AS file_count FROM files WHERE tenant_id = $1',
    [tenantId]
  );

  const usedBytes = Number(usedRes.rows[0].used_bytes);
  const logicalBytes = Number(logicalRes.rows[0].logical_bytes);
  const savedBytes = Math.max(0, logicalBytes - usedBytes);
  const remainingBytes = Math.max(0, quotaBytes - usedBytes);

  return {
    tenantId,
    tenantName: tenantRes.rows[0].name,
    quotaBytes,
    usedBytes,
    remainingBytes,
    logicalBytes,
    savedBytes,
    objectCount: usedRes.rows[0].object_count,
    versionCount: logicalRes.rows[0].version_count,
    fileCount: fileRes.rows[0].file_count,
    percentUsed: quotaBytes > 0 ? Number(((usedBytes / quotaBytes) * 100).toFixed(2)) : 0,
    maxVersionsKept: SYSTEM_PARAMS.MAX_VERSIONS_KEPT,
    shareLinkExpiryMinutes: SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES,
  };
}

export async function recordUsageSnapshot(client, tenantId) {
  const usage = await getTenantUsage(client, tenantId);
  if (!usage) return null;

  await client.query(
    `INSERT INTO usage_snapshots (tenant_id, used_bytes, logical_bytes, file_count)
     VALUES ($1, $2, $3, $4)`,
    [tenantId, usage.usedBytes, usage.logicalBytes, usage.fileCount]
  );

  return usage;
}

export async function logActivity(
  client,
  { tenantId, userId = null, actorName, action, fileId = null, fileName = null, details = null }
) {
  await client.query(
    `INSERT INTO activity_logs (tenant_id, user_id, actor_name, action, file_id, file_name, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [tenantId, userId, actorName, action, fileId, fileName, details]
  );
}
