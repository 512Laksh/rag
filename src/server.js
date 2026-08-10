import config from './config/env.js';
import app from './app.js';
import { warmUpEmbeddings } from './services/embeddingService.js';
import logger from './utils/logger.js';
import fs from 'fs';

/**
 * Server entry point.
 * 1. Ensures the uploads directory exists
 * 2. Pre-warms the embedding model (logs load time)
 * 3. Starts Express on the configured PORT
 */
async function start() {
  // Ensure uploads directory exists
  if (!fs.existsSync('uploads')) {
    fs.mkdirSync('uploads', { recursive: true });
  }

  logger.info('Starting RAG Chatbot server…');
  logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);

  // Pre-warm embedding model (this is slow on cold start)
  try {
    await warmUpEmbeddings();
  } catch (err) {
    logger.error('Failed to load embedding model:', err.message);
    process.exit(1);
  }

  // Start HTTP server
  app.listen(config.PORT, () => {
    logger.info(`🚀 Server listening on http://localhost:${config.PORT}`);
    logger.info('Endpoints:');
    logger.info('  GET  /api/health');
    logger.info('  POST /api/ingest');
    logger.info('  POST /api/chat');
    logger.info('  POST /api/chat/stream');
  });
}

// Handle unhandled rejections
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled rejection:', reason);
});

start();
