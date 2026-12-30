import { createDatabasePool, initializeSchema } from './db.js';

async function main() {
  const pool = createDatabasePool();
  try {
    await initializeSchema(pool);
    console.log('Database schema initialized successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Schema initialization failed:', err.message);
  process.exit(1);
});
