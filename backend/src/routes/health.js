import { Router } from 'express';
import { APP_CONFIG, SYSTEM_PARAMS } from '../config.js';

export function createHealthRouter() {
  const router = Router();

  /**
   * MANDATORY evaluation endpoint required by the Cloud Hackathon rules.
   * Exact shape: { "roll_no": "...", "problem": 3, "commit": "..." }
   */
  router.get('/health', (_req, res) => {
    res.status(200).json({
      roll_no: APP_CONFIG.ROLL_NO,
      problem: APP_CONFIG.PROBLEM_NUMBER,
      commit: APP_CONFIG.COMMIT_SHA,
    });
  });

  /**
   * Public metadata endpoint so the frontend displays the exact live
   * system parameters directly from backend/src/config.js.
   */
  router.get('/api/config', (_req, res) => {
    res.status(200).json({
      quotaBytes: SYSTEM_PARAMS.QUOTA_BYTES,
      quotaMb: SYSTEM_PARAMS.QUOTA_MB,
      shareLinkExpiryMinutes: SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES,
      maxVersionsKept: SYSTEM_PARAMS.MAX_VERSIONS_KEPT,
      allowedExtensions: SYSTEM_PARAMS.ALLOWED_EXTENSIONS,
      allowedTypesLabel: SYSTEM_PARAMS.ALLOWED_TYPES_LABEL,
      aiSummaryEnabled: Boolean(APP_CONFIG.HF_API_TOKEN),
    });
  });

  return router;
}
