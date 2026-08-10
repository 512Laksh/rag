import fs from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';
import config from '../config/env.js';
import { embedBatch } from './embeddingService.js';
import { upsertVectors } from './pineconeService.js';
import logger from '../utils/logger.js';

/**
 * Ingestion service — parses documents, chunks text, embeds locally, upserts to Pinecone.
 */

/** File extensions we accept */
const SUPPORTED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);

/**
 * Check whether a file extension is supported.
 * @param {string} filename
 * @returns {boolean}
 */
export function isSupportedFile(filename) {
  const ext = path.extname(filename).toLowerCase();
  return SUPPORTED_EXTENSIONS.has(ext);
}

/**
 * Extract raw text from an uploaded file.
 * Dispatches to the right parser based on file extension.
 * @param {string} filePath  Absolute path to the uploaded file
 * @param {string} originalName  Original filename (for extension detection)
 * @returns {Promise<string>} Extracted plain text
 */
export async function parseFile(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();

  switch (ext) {
    case '.pdf': {
      const pdfParse = (await import('pdf-parse')).default;
      const buffer = await fs.readFile(filePath);
      const result = await pdfParse(buffer);
      return result.text;
    }

    case '.docx': {
      const mammoth = await import('mammoth');
      const result = await mammoth.extractRawText({ path: filePath });
      return result.value;
    }

    case '.txt':
    case '.md': {
      return await fs.readFile(filePath, 'utf-8');
    }

    default:
      throw Object.assign(
        new Error(`Unsupported file type: ${ext}. Supported: ${[...SUPPORTED_EXTENSIONS].join(', ')}`),
        { statusCode: 400 }
      );
  }
}

/**
 * Full ingestion pipeline: split text → embed → upsert to Pinecone.
 * @param {string} rawText  The full text to ingest
 * @param {string} source   Source identifier (filename or "manual-entry")
 * @returns {Promise<{ documentId: string, chunksIngested: number, source: string }>}
 */
export async function ingestText(rawText, source) {
  const documentId = uuidv4();

  // 1. Split into chunks
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: config.CHUNK_SIZE,
    chunkOverlap: config.CHUNK_OVERLAP,
  });
  const chunks = await splitter.splitText(rawText);

  if (chunks.length === 0) {
    throw Object.assign(
      new Error('Document produced no text chunks after splitting'),
      { statusCode: 400 }
    );
  }

  logger.info(`Split "${source}" into ${chunks.length} chunks`);

  // 2. Embed all chunks in batch
  const vectors = await embedBatch(chunks);
  logger.info(`Embedded ${vectors.length} chunks for "${source}"`);

  // 3. Build Pinecone records with metadata
  const records = chunks.map((text, idx) => ({
    id: `${documentId}-${idx}`,
    values: vectors[idx],
    metadata: {
      text,
      source,
      documentId,
      chunkIndex: idx,
      ingestedAt: new Date().toISOString(),
    },
  }));

  // 4. Upsert to Pinecone (batched internally)
  await upsertVectors(records);

  logger.info(`Ingestion complete: ${documentId} (${chunks.length} chunks from "${source}")`);

  return { documentId, chunksIngested: chunks.length, source };
}
