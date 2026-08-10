import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs/promises';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errorHandler.js';
import { validateRequest } from '../middleware/validateRequest.js';
import { parseFile, ingestText, isSupportedFile } from '../services/ingestionService.js';
import logger from '../utils/logger.js';

const router = Router();

// ── Multer configuration ──
// Store uploads temporarily in /uploads, limit to 10 MB
const storage = multer.diskStorage({
  destination: 'uploads/',
  filename: (_req, file, cb) => {
    const uniqueName = `${Date.now()}-${file.originalname}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    if (isSupportedFile(file.originalname)) {
      cb(null, true);
    } else {
      const ext = path.extname(file.originalname);
      cb(
        Object.assign(
          new Error(`Unsupported file type: "${ext}". Accepted: .pdf, .docx, .txt, .md`),
          { statusCode: 400 }
        )
      );
    }
  },
});

// ── Zod schema for raw text ingestion ──
const textIngestSchema = z.object({
  text: z
    .string({ required_error: '"text" is required' })
    .min(1, '"text" must not be empty')
    .max(500_000, '"text" exceeds maximum length of 500,000 characters'),
  source: z.string().default('manual-entry'),
});

/**
 * POST /api/ingest
 *
 * Accepts either:
 *   1. multipart/form-data with a "file" field (PDF, DOCX, TXT, MD)
 *   2. JSON body { text, source }
 */
router.post(
  '/',
  // Try multer first — if no file field, fall through to JSON path
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        const error = new Error(`Upload error: ${err.message}`);
        error.statusCode = 400;
        return next(error);
      }
      if (err) {
        return next(err);
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    // ── Path A: File upload ──
    if (req.file) {
      const { path: filePath, originalname } = req.file;

      try {
        logger.info(`Ingesting file: ${originalname}`);
        const rawText = await parseFile(filePath, originalname);

        if (!rawText || rawText.trim().length === 0) {
          const error = new Error('File produced no extractable text');
          error.statusCode = 400;
          throw error;
        }

        const result = await ingestText(rawText, originalname);
        return res.status(201).json({ success: true, ...result });
      } finally {
        // Clean up the temp file
        await fs.unlink(filePath).catch(() => {});
      }
    }

    // ── Path B: Raw JSON text ──
    const parsed = textIngestSchema.safeParse(req.body);
    if (!parsed.success) {
      const fields = parsed.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; ');
      const error = new Error(`Validation failed: ${fields}`);
      error.statusCode = 400;
      throw error;
    }

    const { text, source } = parsed.data;
    logger.info(`Ingesting raw text from source: ${source}`);
    const result = await ingestText(text, source);
    return res.status(201).json({ success: true, ...result });
  })
);

export default router;
