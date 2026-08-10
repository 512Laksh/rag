import express from 'express';
import cors from 'cors';
import { errorHandler } from './middleware/errorHandler.js';
import healthRoutes from './routes/health.routes.js';
import ingestRoutes from './routes/ingest.routes.js';
import chatRoutes from './routes/chat.routes.js';

/**
 * Express application setup.
 * Mounts middleware, routes, and the centralized error handler.
 */
const app = express();

// ── Global middleware ──
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// ── Routes ──
app.use('/api/health', healthRoutes);
app.use('/api/ingest', ingestRoutes);
app.use('/api/chat', chatRoutes);

// ── 404 handler ──
app.use((_req, res) => {
  res.status(404).json({
    success: false,
    error: { message: 'Endpoint not found' },
  });
});

// ── Centralized error handler (must be last) ──
app.use(errorHandler);

export default app;
