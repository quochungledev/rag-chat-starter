# RAG Chat Starter

**Zero-dependency, provider-agnostic Retrieval-Augmented Generation (RAG) chat — ingest documents, retrieve with citations, and stream grounded answers over any OpenAI-compatible API.**

[![CI](https://github.com/quochungledev/rag-chat-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/quochungledev/rag-chat-starter/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.18-3c873a.svg)](https://nodejs.org)
[![deps](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen.svg)](package.json)

![RAG Chat Starter UI](docs/screenshot.png)

## Why this exists

Most RAG examples are a pile of frameworks you can't reason about. This one is a
small, readable reference implementation you can actually own end-to-end:

- **Zero runtime dependencies** — only Node.js built-ins (`node:http`, `fetch`, `node:test`).
- **Runs fully offline** — a deterministic embedding model + extractive answer mode mean
  the demo works with no API key and no network.
- **Swap in production models by env** — point `OPENAI_API_KEY` / `OPENAI_BASE_URL` at
  OpenAI, Azure, Groq, Together, Ollama, or any OpenAI-compatible gateway.
- **Grounded answers with citations** — every answer is built from retrieved chunks and
  shows the sources + similarity scores.
- **Streaming SSE** — token-by-token streaming from the model straight to the browser.

## Features

| Area | What you get |
| --- | --- |
| Ingestion | Paragraph-aware chunking with configurable size + overlap |
| Embeddings | `local` feature-hashing embedder (offline) or `openai` embeddings |
| Retrieval | Brute-force cosine similarity over an in-memory index, `top_k` configurable |
| Generation | Streaming chat via OpenAI-compatible `/chat/completions` (SSE) |
| Grounding | System prompt constrained to context, inline `[n]` citations, "I don't know" fallback |
| UI | Single-page chat + document ingest panel (no build step, no framework) |
| Persistence | JSON index on disk (`data/index.json`) |
| Quality | 14 tests via `node --test`, GitHub Actions CI on Node 22 & 24 |

## Architecture

```mermaid
flowchart LR
  U[Browser UI] -->|POST /api/ingest| S[HTTP server]
  S --> C[Chunker]
  C --> E[Embedder]
  E --> V[(Vector store\nJSON)]
  U -->|POST /api/chat| S
  S --> R[Retriever\ncosine top-k]
  R --> V
  R --> P[Prompt builder\n+ citations]
  P --> M[Chat model\nOpenAI-compatible]
  M -->|SSE tokens| U
```

## Quick start

Requires **Node.js >= 22.18** (built-in TypeScript type-stripping, no build step).

```bash
git clone https://github.com/quochungledev/rag-chat-starter.git
cd rag-chat-starter

# 1) run offline (no API key needed)
npm start            # http://127.0.0.1:5175

# 2) or use a real model + embeddings
export OPENAI_API_KEY=sk-...
export EMBEDDER=openai
export CHAT_MODEL=gpt-4o-mini
npm start
```

Open the UI, paste `examples/acme-handbook.md` into the ingest panel, then ask
*"How much is the Pro plan and what is the refund policy?"*.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5175` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address |
| `EMBEDDER` | `local` | `local` (offline) or `openai` |
| `EMBEDDING_MODEL` | `text-embedding-3-small` | Used when `EMBEDDER=openai` |
| `CHAT_MODEL` | `gpt-4o-mini` | Generation model |
| `OPENAI_API_KEY` | — | Enables real LLM + embeddings; otherwise offline mode |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Any OpenAI-compatible endpoint |
| `TOP_K` | `4` | Chunks retrieved per question |
| `CHUNK_SIZE` / `CHUNK_OVERLAP` | `900` / `150` | Chunking window (chars) |
| `DATA_FILE` | `data/index.json` | Persisted index path |

## HTTP API

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| `GET` | `/` | — | Chat UI |
| `GET` | `/api/health` | — | `{ ok, docs, chunks, embedder }` |
| `GET` | `/api/sources` | — | `[{ source, chunks }]` |
| `POST` | `/api/ingest` | `{ source, text }` | `{ added, docs, chunks }` |
| `POST` | `/api/chat` | `{ message }` | SSE stream of `context` → `token*` → `done` |
| `POST` | `/api/reset` | — | `{ ok: true }` |

`/api/chat` emits Server-Sent Events:

```text
data: {"type":"context","citations":[{"ref":1,"source":"faq.txt","score":0.83,"snippet":"..."}]}
data: {"type":"token","value":"The Pro plan "}
data: {"type":"token","value":"costs $49 per month [1]."}
data: {"type":"done"}
data: [DONE]
```

## How it works

1. **Chunk** — text is normalized and split into overlapping windows on paragraph/sentence
   boundaries (`src/text.ts`).
2. **Embed** — each chunk becomes a vector. The offline embedder uses feature hashing of
   tokens into a fixed 256-dim space; the OpenAI embedder calls `/embeddings`.
3. **Index** — vectors live in a `VectorStore` with cosine search and JSON persistence
   (`src/store.ts`).
4. **Retrieve** — the question is embedded and the top-k chunks are scored by cosine.
5. **Prompt** — retrieved chunks are numbered and injected into a system prompt that
   forbids answering outside the context (`src/rag.ts`).
6. **Generate + stream** — the model streams tokens back to the browser as SSE
   (`src/llm.ts`, `src/server.ts`).

## Project structure

```
.
├── src/
│   ├── config.ts    # env parsing
│   ├── text.ts      # normalize, tokenize, chunk, stable ids
│   ├── embed.ts     # local hashing + OpenAI embedders
│   ├── store.ts     # vector store + cosine
│   ├── rag.ts       # ingest / retrieve / prompt
│   ├── llm.ts       # streaming + offline extractive model
│   ├── server.ts    # HTTP + SSE
│   └── ui.ts        # single-page UI
├── test/            # node:test suites (14 tests)
├── examples/        # sample documents
└── .github/workflows/ci.yml
```

## Testing

```bash
npm test          # node --test test/*.test.ts
```

Covers chunking, embeddings, cosine ranking, retrieval relevance, prompt grounding,
and an end-to-end HTTP test that ingests a document and asserts a cited SSE answer.

## Roadmap

- [ ] Hybrid retrieval (BM25 + vectors) with reciprocal rank fusion
- [ ] Pluggable vector backends (pgvector, sqlite-vec)
- [ ] Re-ranking with a cross-encoder
- [ ] Streaming citations rendered inline as footnotes

## License

MIT © quochungledev
