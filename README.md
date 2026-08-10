# RAG Chatbot Backend

A production-quality Retrieval-Augmented Generation chatbot backend built with Node.js, LangGraph, Pinecone, Groq, and local HuggingFace embeddings.

## Architecture

```
User ──► Express API
              │
              ├── POST /api/ingest
              │     │
              │     ▼
              │   Parse file (PDF/DOCX/TXT/MD)
              │     │
              │     ▼
              │   Chunk text (RecursiveCharacterTextSplitter)
              │     │
              │     ▼
              │   Embed locally (all-MiniLM-L6-v2 via ONNX)
              │     │
              │     ▼
              │   Upsert to Pinecone
              │
              └── POST /api/chat
                    │
                    ▼
                  LangGraph StateGraph
                    │
                    ├── retrieve: embed query → Pinecone similarity search
                    │
                    └── generate: context + history → Groq LLM → answer
```

## Prerequisites

- **Node.js** v20 or later
- **Pinecone** account (free tier works)
- **Groq** API key (free tier works)

## 1. Create the Pinecone Index

In the [Pinecone Console](https://app.pinecone.io/):

1. Click **Create Index**
2. Set:
   - **Name**: `rag-chatbot-index`
   - **Dimensions**: `384`
   - **Metric**: `cosine`
   - **Spec**: Serverless (choose your preferred cloud/region)
3. Click **Create**

## 2. Configure Environment Variables

```bash
cp .env.example .env
```

Edit `.env` and fill in your real keys:

```
GROQ_API_KEY=gsk_...
PINECONE_API_KEY=pcsk_...
```

## 3. Install & Run

```bash
npm install
npm run dev
```

> **Note:** The first startup downloads the embedding model (~80 MB) and loads it into memory. This takes 10-30 seconds. Subsequent starts are faster (cached).

## 4. Example Requests

### Health Check

```bash
curl http://localhost:3000/api/health
```

### Ingest a Text File

```bash
curl -X POST http://localhost:3000/api/ingest \
  -F "file=@./my-document.txt"
```

### Ingest a PDF

```bash
curl -X POST http://localhost:3000/api/ingest \
  -F "file=@./research-paper.pdf"
```

### Ingest Raw Text

```bash
curl -X POST http://localhost:3000/api/ingest \
  -H "Content-Type: application/json" \
  -d '{
    "text": "LangGraph is a library for building stateful, multi-actor applications with LLMs.",
    "source": "manual-entry"
  }'
```

### Chat

```bash
curl -X POST http://localhost:3000/api/chat \
  -H "Content-Type: application/json" \
  -d '{
    "message": "What is LangGraph?",
    "sessionId": "session-1"
  }'
```

### Chat (Streaming via SSE)

```bash
curl -N -X POST http://localhost:3000/api/chat/stream \
  -H "Content-Type: application/json" \
  -d '{
    "message": "Explain the main concepts from the uploaded document.",
    "sessionId": "session-1"
  }'
```

## Environment Variables Reference

| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `3000` | Server port |
| `GROQ_API_KEY` | **Yes** | — | Groq API key |
| `GROQ_MODEL` | No | `llama-3.3-70b-versatile` | Groq model name |
| `PINECONE_API_KEY` | **Yes** | — | Pinecone API key |
| `PINECONE_INDEX_NAME` | No | `rag-chatbot-index` | Pinecone index name |
| `EMBEDDING_MODEL` | No | `Xenova/all-MiniLM-L6-v2` | HuggingFace model for embeddings |
| `CHUNK_SIZE` | No | `800` | Text chunk size in characters |
| `CHUNK_OVERLAP` | No | `150` | Overlap between chunks |
| `TOP_K` | No | `4` | Number of similar chunks to retrieve |

## License

MIT
