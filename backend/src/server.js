import { APP_CONFIG, SYSTEM_PARAMS } from './config.js';
import { createDatabasePool, initializeSchema } from './db.js';
import { createSupabaseStorageAdapter } from './storage.js';
import { createApp } from './app.js';

async function start() {
  const pool = createDatabasePool();
  const storage = createSupabaseStorageAdapter();

  await initializeSchema(pool);
  await storage.ensureReady();

  const app = createApp({ pool, storage });

  app.listen(APP_CONFIG.PORT, () => {
    console.log(
      `CampusDrive API listening on port ${APP_CONFIG.PORT} | commit=${APP_CONFIG.COMMIT_SHA} | quota=${SYSTEM_PARAMS.QUOTA_MB}MB | versions=${SYSTEM_PARAMS.MAX_VERSIONS_KEPT} | shareExpiry=${SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES}m | storage=${storage.provider}(${storage.bucket})`
    );
  });
}

start().catch((err) => {
  console.error('Failed to start CampusDrive API:', err.message);
  process.exit(1);
});
