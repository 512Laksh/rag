import { Router } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { asyncHandler } from '../middleware/errorHandler.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { runChat, streamChat } from '../services/chatGraph.js';
import logger from '../utils/logger.js';

const router = Router();

// ── Max message length ──
const MAX_MESSAGE_LENGTH = 4000;

// ── Zod schema for chat requests ──
const chatSchema = z.object({
  message: z
    .string({ required_error: '"message" is required' })
    .min(1, '"message" must not be empty')
    .max(MAX_MESSAGE_LENGTH, `"message" exceeds maximum length of ${MAX_MESSAGE_LENGTH} characters`),
  sessionId: z.string().optional(),
});

/**
 * POST /api/chat
 * Non-streaming chat endpoint.
 * Body: { message: string, sessionId?: string }
 * Response: { answer, sources, sessionId }
 */
router.post(
  '/',
  validateRequest(chatSchema),
  asyncHandler(async (req, res) => {
    const { message, sessionId: providedSessionId } = req.validatedBody;
    const sessionId = providedSessionId || uuidv4();

    logger.info(`Chat request [${sessionId}]: "${message.slice(0, 80)}…"`);

    const result = await runChat(sessionId, message);
    res.json(result);
  })
);

/**
 * POST /api/chat/stream
 * SSE streaming chat endpoint.
 * Body: { message: string, sessionId?: string }
 * Streams: token events, then sources, then done.
 */
router.post(
  '/stream',
  validateRequest(chatSchema),
  asyncHandler(async (req, res) => {
    const { message, sessionId: providedSessionId } = req.validatedBody;
    const sessionId = providedSessionId || uuidv4();

    logger.info(`Stream chat request [${sessionId}]: "${message.slice(0, 80)}…"`);

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering
    res.flushHeaders();

    try {
      for await (const event of streamChat(sessionId, message)) {
        switch (event.type) {
          case 'sources':
            res.write(`event: sources\ndata: ${JSON.stringify(event.data)}\n\n`);
            break;
          case 'token':
            res.write(`event: token\ndata: ${JSON.stringify(event.data)}\n\n`);
            break;
          case 'done':
            res.write(`event: done\ndata: ${JSON.stringify(event.data)}\n\n`);
            break;
        }
      }
    } catch (err) {
      logger.error(`Stream error [${sessionId}]:`, err.message);
      res.write(`event: error\ndata: ${JSON.stringify({ error: err.message })}\n\n`);
    } finally {
      res.end();
    }
  })
);

export default router;
