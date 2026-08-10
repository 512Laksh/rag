import 'dotenv/config';
import { z } from 'zod';

/**
 * Schema for environment variables.
 * Required keys fail fast with a clear error; optional keys have defaults.
 */
const envSchema = z.object({
  PORT: z.coerce.number().default(3000),

  // ── Groq ──
  GROQ_API_KEY: z
    .string({ required_error: 'GROQ_API_KEY is required' })
    .min(1, 'GROQ_API_KEY must not be empty'),
  GROQ_MODEL: z.string().default('llama-3.3-70b-versatile'),

  // ── Pinecone ──
  PINECONE_API_KEY: z
    .string({ required_error: 'PINECONE_API_KEY is required' })
    .min(1, 'PINECONE_API_KEY must not be empty'),
  PINECONE_INDEX_NAME: z.string().default('rag-chatbot-index'),

  // ── Embeddings ──
  EMBEDDING_MODEL: z.string().default('Xenova/all-MiniLM-L6-v2'),

  // ── Chunking ──
  CHUNK_SIZE: z.coerce.number().default(800),
  CHUNK_OVERLAP: z.coerce.number().default(150),

  // ── Retrieval ──
  TOP_K: z.coerce.number().default(4),
});

/**
 * Parse and validate environment variables.
 * Throws immediately on startup if required keys are missing.
 */
const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌  Invalid environment variables:');
  for (const issue of parsed.error.issues) {
    console.error(`   • ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

/** Frozen, validated config object */
const config = Object.freeze(parsed.data);

export default config;
