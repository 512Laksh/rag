import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler.js';
import { checkConnection } from '../services/pineconeService.js';

const router = Router();

/**
 * GET /api/health
 * Basic health check — optionally verifies Pinecone index reachability.
 */
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const pineconeOk = await checkConnection();

    res.json({
      status: 'ok',
      uptime: Math.floor(process.uptime()),
      pinecone: pineconeOk ? 'connected' : 'error',
      timestamp: new Date().toISOString(),
    });
  })
);

export default router;
