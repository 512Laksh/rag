import logger from '../utils/logger.js';

/**
 * Centralized Express error handler middleware.
 *
 * Maps errors to appropriate HTTP status codes:
 *   - 400: Validation errors, bad input
 *   - 502: Upstream service failures (Groq, Pinecone)
 *   - 500: Everything else
 */
export function errorHandler(err, _req, res, _next) {
  // Determine status code
  let statusCode = err.statusCode || err.status || 500;

  // Detect upstream failures
  if (
    err.message?.includes('Pinecone') ||
    err.message?.includes('Groq') ||
    err.message?.includes('ECONNREFUSED') ||
    err.message?.includes('fetch failed') ||
    err.code === 'ECONNREFUSED'
  ) {
    statusCode = 502;
  }

  // Log the error (full stack for 500s, message-only for client errors)
  if (statusCode >= 500) {
    logger.error(`[${statusCode}] ${err.message}`, err.stack);
  } else {
    logger.warn(`[${statusCode}] ${err.message}`);
  }

  res.status(statusCode).json({
    success: false,
    error: {
      message: err.message || 'Internal server error',
      ...(process.env.NODE_ENV === 'development' && statusCode >= 500
        ? { stack: err.stack }
        : {}),
    },
  });
}

/**
 * Wraps an async route handler to catch unhandled promise rejections.
 * @param {Function} fn  Async Express route handler
 * @returns {Function}   Wrapped handler that forwards errors to next()
 */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
