import 'dotenv/config';
import { execSync } from 'node:child_process';

/**
 * Resolve the current git commit SHA (short 7-char form) for GET /health.
 * Prefers platform-injected env vars (Render/Vercel/manual) so it works
 * cleanly inside stateless containers without a .git directory.
 */
function resolveCommitSha() {
  const fromEnv =
    process.env.COMMIT_SHA ||
    process.env.RENDER_GIT_COMMIT ||
    process.env.VERCEL_GIT_COMMIT_SHA;
  if (fromEnv && fromEnv.trim()) {
    return fromEnv.trim().slice(0, 7);
  }
  try {
    return execSync('git rev-parse --short=7 HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return 'local';
  }
}

/**
 * SINGLE SOURCE OF TRUTH — System parameters required on Page 1 of the problem statement.
 * Evaluators may ask you to change one of these values live during the viva.
 */
export const SYSTEM_PARAMS = Object.freeze({
  // Quota per tenant: 15 MB
  QUOTA_MB: 15,
  QUOTA_BYTES: 15 * 1024 * 1024,

  // Share-link expiry: 10 minutes
  SHARE_LINK_EXPIRY_MINUTES: 10,

  // File versions kept per logical file (older versions are auto-deleted)
  MAX_VERSIONS_KEPT: 3,

  // Allowed file extensions (anything else is rejected)
  ALLOWED_EXTENSIONS: Object.freeze(['pdf', 'png', 'jpg', 'jpeg', 'docx']),

  // Human-readable label shown in UI and error messages
  ALLOWED_TYPES_LABEL: 'PDF, PNG, JPG, and DOCX',

  // Allowed MIME types mapped to canonical extension labels
  ALLOWED_MIME_TYPES: Object.freeze({
    'application/pdf': 'pdf',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  }),
});

export const APP_CONFIG = Object.freeze({
  PORT: Number(process.env.PORT || 4000),
  NODE_ENV: process.env.NODE_ENV || 'development',

  // Returned by mandatory GET /health endpoint
  ROLL_NO: process.env.ROLL_NO || '2500320100863',
  PROBLEM_NUMBER: 3,
  COMMIT_SHA: resolveCommitSha(),

  // Database (Supabase Postgres or Neon Postgres)
  DATABASE_URL: process.env.DATABASE_URL || '',
  DATABASE_SSL: process.env.DATABASE_SSL !== 'false',

  // Real cloud object storage (Supabase Storage — zero local disk usage)
  SUPABASE_URL: process.env.SUPABASE_URL || '',
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  SUPABASE_STORAGE_BUCKET: process.env.SUPABASE_STORAGE_BUCKET || 'campusdrive-files',

  // Stateless JWT auth
  JWT_SECRET: process.env.JWT_SECRET || 'dev-only-change-this-secret-in-production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '24h',

  // Allowed frontend origin(s) for CORS (comma-separated)
  CORS_ORIGINS: (process.env.CORS_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),

  // Optional card-free AI bonus (Hugging Face Inference API)
  HF_API_TOKEN: process.env.HF_API_TOKEN || '',
  HF_SUMMARY_MODEL: process.env.HF_SUMMARY_MODEL || 'sshleifer/distilbart-cnn-12-6',
});
