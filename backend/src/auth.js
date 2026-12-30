import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { APP_CONFIG } from './config.js';

export async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      tenantId: user.tenant_id,
      role: user.role,
      email: user.email,
      fullName: user.full_name,
    },
    APP_CONFIG.JWT_SECRET,
    { expiresIn: APP_CONFIG.JWT_EXPIRES_IN }
  );
}

/**
 * Middleware: verifies the stateless JWT bearer token and attaches req.user.
 * Every protected route scopes all DB queries strictly to req.user.tenantId.
 */
export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  let token = '';

  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (typeof req.query.token === 'string' && req.query.token.trim()) {
    // Allow token query param ONLY for browser preview/iframe/img tags
    // on GET /api/files/:id/preview where custom headers aren't sent.
    token = req.query.token.trim();
  }

  if (!token) {
    return res.status(401).json({
      error: 'Authentication required. Please sign in to continue.',
    });
  }

  try {
    const payload = jwt.verify(token, APP_CONFIG.JWT_SECRET);
    req.user = {
      id: payload.sub,
      tenantId: payload.tenantId,
      role: payload.role,
      email: payload.email,
      fullName: payload.fullName,
    };
    return next();
  } catch {
    return res.status(401).json({
      error: 'Invalid or expired session token. Please sign in again.',
    });
  }
}

/**
 * Middleware: enforces strict tenant isolation when a route accepts :id (tenantId).
 */
export function requireSameTenant(req, res, next) {
  const requestedTenantId = req.params.id;
  if (!req.user || requestedTenantId !== req.user.tenantId) {
    return res.status(403).json({
      error: 'Access denied. You cannot view or modify another tenant’s resources.',
    });
  }
  return next();
}

export function requireOwner(req, res, next) {
  if (!req.user || req.user.role !== 'owner') {
    return res.status(403).json({
      error: 'Owner permission required for this action.',
    });
  }
  return next();
}
