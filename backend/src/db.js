import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { APP_CONFIG } from './config.js';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createDatabasePool() {
  if (!APP_CONFIG.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL is not configured. Add your Supabase Postgres or Neon Postgres connection string in environment variables.'
    );
  }

  return new Pool({
    connectionString: APP_CONFIG.DATABASE_URL,
    ssl: APP_CONFIG.DATABASE_SSL ? { rejectUnauthorized: false } : false,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

export async function initializeSchema(pool) {
  const schemaPath = path.join(__dirname, '..', 'sql', 'schema.sql');
  const sql = await fs.readFile(schemaPath, 'utf8');
  await pool.query(sql);
}

/**
 * Helper to execute work inside a PostgreSQL transaction.
 */
export async function withTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
