import logger from '../utils/logger.js';

/**
 * Embedding service — runs Xenova/all-MiniLM-L6-v2 locally via ONNX Runtime.
 *
 * The pipeline is loaded once (singleton) and reused for every request.
 * Output vectors are 384-dimensional, mean-pooled and L2-normalized,
 * matching the Pinecone index configuration.
 */

let pipelineInstance = null;
let isLoading = false;
let loadPromise = null;

/**
 * Lazily load the feature-extraction pipeline.
 * Ensures only one load happens even if called concurrently.
 * @returns {Promise<Function>} The pipeline function
 */
async function getPipeline() {
  if (pipelineInstance) return pipelineInstance;

  // If already loading, wait for the same promise
  if (isLoading) return loadPromise;

  isLoading = true;
  const startTime = Date.now();

  loadPromise = (async () => {
    // Dynamic import — @huggingface/transformers is ESM-only
    const { pipeline } = await import('@huggingface/transformers');
    const modelName = (await import('../config/env.js')).default.EMBEDDING_MODEL;

    logger.info(`Loading embedding model: ${modelName} …`);

    pipelineInstance = await pipeline('feature-extraction', modelName, {
      // Use quantized ONNX model for faster CPU inference
      dtype: 'fp32',
    });

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    logger.info(`Embedding model loaded in ${elapsed}s`);

    return pipelineInstance;
  })();

  return loadPromise;
}

/**
 * Mean-pool token embeddings and L2-normalize the result.
 * @param {import('onnxruntime-node').Tensor} output  Pipeline output tensor
 * @returns {number[]} Normalized 384-d vector
 */
function meanPoolAndNormalize(output) {
  const data = output.data;            // Float32Array
  const dims = output.dims;            // [1, seqLen, hiddenSize]
  const seqLen = dims[1];
  const hiddenSize = dims[2];

  // Mean-pool across the sequence dimension
  const pooled = new Float64Array(hiddenSize);
  for (let t = 0; t < seqLen; t++) {
    const offset = t * hiddenSize;
    for (let h = 0; h < hiddenSize; h++) {
      pooled[h] += data[offset + h];
    }
  }
  for (let h = 0; h < hiddenSize; h++) {
    pooled[h] /= seqLen;
  }

  // L2-normalize
  let norm = 0;
  for (let h = 0; h < hiddenSize; h++) {
    norm += pooled[h] * pooled[h];
  }
  norm = Math.sqrt(norm);
  const normalized = new Array(hiddenSize);
  for (let h = 0; h < hiddenSize; h++) {
    normalized[h] = pooled[h] / norm;
  }

  return normalized;
}

/**
 * Embed a single text string.
 * @param {string} text
 * @returns {Promise<number[]>} 384-dimensional normalized vector
 */
export async function embedText(text) {
  const extractor = await getPipeline();
  const output = await extractor(text, { pooling: 'none', normalize: false });
  return meanPoolAndNormalize(output);
}

/**
 * Embed a batch of text strings.
 * Processes them sequentially through the pipeline (ONNX handles internal batching).
 * @param {string[]} texts
 * @returns {Promise<number[][]>} Array of 384-d vectors
 */
export async function embedBatch(texts) {
  const extractor = await getPipeline();
  const vectors = [];

  for (const text of texts) {
    const output = await extractor(text, { pooling: 'none', normalize: false });
    vectors.push(meanPoolAndNormalize(output));
  }

  return vectors;
}

/**
 * Pre-warm the embedding model (call at server startup).
 */
export async function warmUpEmbeddings() {
  await getPipeline();
}
