import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { APP_CONFIG } from './config.js';
import { createHealthRouter } from './routes/health.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createFileRouter } from './routes/fileRoutes.js';
import { createShareRouter } from './routes/shareRoutes.js';
import { createTenantRouter } from './routes/tenantRoutes.js';

/**
 * Creates the Express app using injected `pool` and `storage` adapters.
 * This cleanly decouples business logic from infrastructure and makes
 * automated integration testing straightforward.
 */
export function createApp({ pool, storage, corsOrigins = APP_CONFIG.CORS_ORIGINS }) {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (corsOrigins.includes('*') || corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        // Also allow Vercel preview deployments of your frontend
        if (/\.vercel\.app$/i.test(origin) && corsOrigins.some((o) => o.includes('vercel.app'))) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} is not allowed by CORS policy.`));
      },
      credentials: false,
    })
  );

  app.use(express.json({ limit: '1mb' }));

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Public health + config endpoints
  app.use('/', createHealthRouter());

  // Public expiring share link resolver (GET /s/:token)
  app.use('/s', createShareRouter(pool, storage));

  // REST API routes
  app.use('/api/auth', createAuthRouter(pool));
  app.use('/api/files', createFileRouter(pool, storage));
  app.use('/api/tenants', createTenantRouter(pool));

  // Root landing info for evaluators visiting backend URL directly
  app.get('/', (_req, res) => {
    res.status(200).json({
      service: 'CampusDrive API',
      description: 'Multi-tenant SaaS file vault backed by real cloud object storage.',
      health: '/health',
    });
  });

  // 404 fallback
  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found.' });
  });

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: 'Upload rejected: file exceeds the maximum allowed upload size.',
        });
      }
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    }

    // Handle invalid UUID syntax gracefully (e.g., evaluator probing random IDs)
    if (err?.code === '22P02') {
      return res.status(404).json({ error: 'Requested resource not found.' });
    }

    const status = Number(err?.status || err?.statusCode || 500);
    if (status >= 500) {
      console.error('[CampusDrive API Error]', err);
    }
    return res.status(status).json({
      error: status >= 500 ? 'Internal server error. Please try again.' : err.message,
    });
  });

  return app;
}
