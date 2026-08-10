import { StateGraph, Annotation, MemorySaver } from '@langchain/langgraph';
import { ChatGroq } from '@langchain/groq';
import { HumanMessage, AIMessage, SystemMessage } from '@langchain/core/messages';
import config from '../config/env.js';
import { embedText } from './embeddingService.js';
import { similaritySearch } from './pineconeService.js';
import logger from '../utils/logger.js';

/**
 * LangGraph chat orchestration.
 *
 * StateGraph with two nodes:
 *   START → retrieve → generate → END
 *
 * Conversation memory is persisted per sessionId via MemorySaver checkpointer.
 */

// ── Similarity threshold ──
// Results below this score are considered irrelevant
const SIMILARITY_THRESHOLD = 0.3;

// ── State annotation ──
const ChatState = Annotation.Root({
  message:       Annotation({ reducer: (_, v) => v, default: () => '' }),
  sessionId:     Annotation({ reducer: (_, v) => v, default: () => '' }),
  retrievedDocs: Annotation({ reducer: (_, v) => v, default: () => [] }),
  answer:        Annotation({ reducer: (_, v) => v, default: () => '' }),
  sources:       Annotation({ reducer: (_, v) => v, default: () => [] }),
  messages:      Annotation({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
});

// ── LLM ──
const llm = new ChatGroq({
  apiKey: config.GROQ_API_KEY,
  model: config.GROQ_MODEL,
  temperature: 0.4,
});

// ── Nodes ──

/**
 * Retrieve node: embed the user query, search Pinecone, filter by threshold.
 */
async function retrieve(state) {
  logger.debug(`Retrieving context for: "${state.message.slice(0, 80)}…"`);

  const queryVector = await embedText(state.message);
  const results = await similaritySearch(queryVector, config.TOP_K);

  // Filter by similarity threshold
  const relevant = results.filter((r) => r.score >= SIMILARITY_THRESHOLD);

  const retrievedDocs = relevant.map((r) => ({
    text: r.metadata.text,
    source: r.metadata.source,
    chunkIndex: r.metadata.chunkIndex,
    score: r.score,
  }));

  const sources = relevant.map((r) => ({
    source: r.metadata.source,
    chunkIndex: r.metadata.chunkIndex,
    score: r.score,
  }));

  logger.info(`Retrieved ${retrievedDocs.length} relevant chunks (of ${results.length} total)`);

  return { retrievedDocs, sources };
}

/**
 * Generate node: build a grounded prompt, call Groq, return the answer.
 */
async function generate(state) {
  const { message, retrievedDocs, messages: history } = state;

  // Build context block from retrieved chunks
  let contextBlock = '';
  if (retrievedDocs.length > 0) {
    contextBlock = retrievedDocs
      .map((doc, i) => `[${i + 1}] (source: ${doc.source}, chunk: ${doc.chunkIndex}, score: ${doc.score.toFixed(3)})\n${doc.text}`)
      .join('\n\n');
  }

  // System prompt
  const systemPrompt = retrievedDocs.length > 0
    ? `You are a helpful RAG assistant. Answer the user's question using ONLY the context provided below. If the context doesn't contain enough information, say so honestly — do not make up information.

CONTEXT:
${contextBlock}

INSTRUCTIONS:
- Ground your answer in the provided context.
- Cite sources when possible (e.g., "According to [source]…").
- If the context is insufficient, clearly state: "I don't have enough information in the available documents to answer this question."
- Be concise but thorough.`
    : `You are a helpful RAG assistant. The user asked a question, but no relevant documents were found in the knowledge base. Politely let them know that you don't have any relevant information in the available documents, and suggest they ingest relevant documents first using the /api/ingest endpoint.`;

  // Build message array for the LLM
  const llmMessages = [new SystemMessage(systemPrompt)];

  // Add conversation history (keep last 10 exchanges to stay within context limits)
  const recentHistory = history.slice(-20); // 20 messages = ~10 exchanges
  for (const msg of recentHistory) {
    if (msg.role === 'user') {
      llmMessages.push(new HumanMessage(msg.content));
    } else if (msg.role === 'assistant') {
      llmMessages.push(new AIMessage(msg.content));
    }
  }

  // Add current user message
  llmMessages.push(new HumanMessage(message));

  // Call Groq
  const response = await llm.invoke(llmMessages);
  const answer = response.content;

  // Update conversation history
  const newMessages = [
    { role: 'user', content: message },
    { role: 'assistant', content: answer },
  ];

  return { answer, messages: newMessages };
}

// ── Build the graph ──
const workflow = new StateGraph(ChatState)
  .addNode('retrieve', retrieve)
  .addNode('generate', generate)
  .addEdge('__start__', 'retrieve')
  .addEdge('retrieve', 'generate')
  .addEdge('generate', '__end__');

// Memory checkpointer — keyed by sessionId (thread_id)
const checkpointer = new MemorySaver();
const graph = workflow.compile({ checkpointer });

/**
 * Run the chat graph (non-streaming).
 * @param {string} sessionId  Conversation session ID
 * @param {string} message    User message
 * @returns {Promise<{ answer: string, sources: Array, sessionId: string }>}
 */
export async function runChat(sessionId, message) {
  const result = await graph.invoke(
    { message, sessionId },
    { configurable: { thread_id: sessionId } }
  );

  return {
    answer: result.answer,
    sources: result.sources,
    sessionId,
  };
}

/**
 * Stream the chat graph via SSE (token-level streaming from Groq).
 * Yields events: { type: 'token' | 'sources' | 'done', data: ... }
 * @param {string} sessionId
 * @param {string} message
 * @returns {AsyncGenerator}
 */
export async function* streamChat(sessionId, message) {
  // First, run the retrieve step to get context
  const queryVector = await embedText(message);
  const results = await similaritySearch(queryVector, config.TOP_K);
  const relevant = results.filter((r) => r.score >= SIMILARITY_THRESHOLD);

  const retrievedDocs = relevant.map((r) => ({
    text: r.metadata.text,
    source: r.metadata.source,
    chunkIndex: r.metadata.chunkIndex,
    score: r.score,
  }));

  const sources = relevant.map((r) => ({
    source: r.metadata.source,
    chunkIndex: r.metadata.chunkIndex,
    score: r.score,
  }));

  // Emit sources first
  yield { type: 'sources', data: sources };

  // Build prompt (same logic as generate node)
  let contextBlock = '';
  if (retrievedDocs.length > 0) {
    contextBlock = retrievedDocs
      .map((doc, i) => `[${i + 1}] (source: ${doc.source}, chunk: ${doc.chunkIndex}, score: ${doc.score.toFixed(3)})\n${doc.text}`)
      .join('\n\n');
  }

  const systemPrompt = retrievedDocs.length > 0
    ? `You are a helpful RAG assistant. Answer the user's question using ONLY the context provided below. If the context doesn't contain enough information, say so honestly — do not make up information.

CONTEXT:
${contextBlock}

INSTRUCTIONS:
- Ground your answer in the provided context.
- Cite sources when possible.
- If the context is insufficient, clearly state: "I don't have enough information in the available documents to answer this question."
- Be concise but thorough.`
    : `You are a helpful RAG assistant. The user asked a question, but no relevant documents were found in the knowledge base. Politely let them know that you don't have any relevant information in the available documents, and suggest they ingest relevant documents first.`;

  // Get conversation history from checkpointer
  let history = [];
  try {
    const checkpoint = await checkpointer.get({ configurable: { thread_id: sessionId } });
    if (checkpoint?.channel_values?.messages) {
      history = checkpoint.channel_values.messages.slice(-20);
    }
  } catch {
    // No existing history, that's fine
  }

  const llmMessages = [new SystemMessage(systemPrompt)];
  for (const msg of history) {
    if (msg.role === 'user') {
      llmMessages.push(new HumanMessage(msg.content));
    } else if (msg.role === 'assistant') {
      llmMessages.push(new AIMessage(msg.content));
    }
  }
  llmMessages.push(new HumanMessage(message));

  // Stream tokens from Groq
  let fullAnswer = '';
  const stream = await llm.stream(llmMessages);
  for await (const chunk of stream) {
    const token = chunk.content;
    if (token) {
      fullAnswer += token;
      yield { type: 'token', data: token };
    }
  }

  // Save to conversation history via the graph (run a non-streaming invoke to save state)
  // We do this by directly invoking the graph with pre-computed results
  await graph.invoke(
    { message, sessionId },
    { configurable: { thread_id: sessionId } }
  );

  yield { type: 'done', data: { answer: fullAnswer, sources, sessionId } };
}
