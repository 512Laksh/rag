import { Pinecone } from '@pinecone-database/pinecone';
import config from '../config/env.js';
import logger from '../utils/logger.js';

/**
 * Pinecone vector database service.
 * Initializes the client once and provides helpers for upsert + query.
 */

let pineconeClient = null;
let indexHandle = null;

/**
 * Get the Pinecone client (lazily initialized).
 */
function getClient() {
  if (!pineconeClient) {
    pineconeClient = new Pinecone({ apiKey: config.PINECONE_API_KEY });
    logger.info('Pinecone client initialized');
  }
  return pineconeClient;
}

/**
 * Get a handle to the configured Pinecone index.
 * @returns {import('@pinecone-database/pinecone').Index}
 */
export function getIndex() {
  if (!indexHandle) {
    const client = getClient();
    indexHandle = client.index(config.PINECONE_INDEX_NAME);
    logger.info(`Using Pinecone index: ${config.PINECONE_INDEX_NAME}`);
  }
  return indexHandle;
}

/**
 * Upsert vectors into Pinecone in batches.
 * Each record: { id, values, metadata }
 * @param {Array<{ id: string, values: number[], metadata: object }>} vectors
 * @param {number} [batchSize=100]
 */
export async function upsertVectors(vectors, batchSize = 100) {
  const index = getIndex();

  for (let i = 0; i < vectors.length; i += batchSize) {
    const batch = vectors.slice(i, i + batchSize);
    await index.upsert(batch);
    logger.debug(`Upserted batch ${Math.floor(i / batchSize) + 1} (${batch.length} vectors)`);
  }

  logger.info(`Upserted ${vectors.length} vectors total`);
}

/**
 * Query Pinecone for similar vectors.
 * @param {number[]} queryVector  384-d query embedding
 * @param {number}   [topK]      Number of results (defaults to env TOP_K)
 * @returns {Promise<Array<{ id: string, score: number, metadata: object }>>}
 */
export async function similaritySearch(queryVector, topK = config.TOP_K) {
  const index = getIndex();

  const result = await index.query({
    vector: queryVector,
    topK,
    includeMetadata: true,
  });

  return (result.matches || []).map((m) => ({
    id: m.id,
    score: m.score,
    metadata: m.metadata,
  }));
}

/**
 * Check that the Pinecone index is reachable.
 * @returns {Promise<boolean>}
 */
export async function checkConnection() {
  try {
    const client = getClient();
    const desc = await client.describeIndex(config.PINECONE_INDEX_NAME);
    return !!desc;
  } catch (err) {
    logger.error('Pinecone connection check failed', err.message);
    return false;
  }
}
