# Grounded — a citation-first RAG support copilot

**Drop in your support docs, ask a question, get an answer that cites the exact chunk it came from — plus a dashboard that shows retrieval quality, evidence per source, and when the bot should refuse.**

[![CI](https://github.com/quochungledev/rag-chat-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/quochungledev/rag-chat-starter/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.18-3c873a.svg)](https://nodejs.org)
[![deps](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen.svg)](package.json)

![Grounded support copilot](docs/screenshot.png)

## What this is

A small, production-shaped RAG application you can run end-to-end in one process:

- **Hybrid retrieval** — BM25, a hashed-vector signal, heading match, query coverage,
  and an evidence score are blended into one ranking (no vector DB required).
- **Citation-first answers** — every reply is built from retrieved chunks; each answer
  ships with source, chunk id, score, and per-signal breakdown you can inspect.
- **An eval harness, not vibes** — 24 golden cases (20 answerable + 4 traps) measure
  hit@5, MRR, citation@1, answer coverage, refusal accuracy, and latency. The same
  numbers drive the dashboard in the screenshot.
- **Refusal behaviour** — if the best chunk is weak or barely covers the question, the
  app refuses instead of inventing an answer.
- **Degraded mode** — if the LLM call fails, answers fall back to an extractive reply
  from the top chunk, and the UI says so instead of showing an error.
- **Zero runtime dependencies** — Node built-ins only (`node:http`, `fetch`, `node:test`).
  Works fully offline with a deterministic embedder and an extractive model.

## Measured on the bundled eval set

Reproduce with `curl -s localhost:5175/api/overview` (or the Evaluations screen):

| Metric | Result | What it means |
| --- | ---: | --- |
| hit@5 | **100%** | The gold document is in the top 5 for all 20 answerable questions |
| MRR | **1.00** | The best chunk is ranked first every time |
| citation@1 | **100%** | The answer cites the document a human would cite |
| Answer coverage | **100%** | Expected key facts (`$49`, `99.9%`, `30 days`, …) appear in the top context |
| Refusal accuracy | **75%** (3/4) | Refuses 3 of 4 out-of-scope questions; `crypto` is a documented near-miss |
| Retrieval latency | **p50 1.4 ms · p95 1.9 ms** | Per question, local hash embedder, no network |
| Corpus | **11 docs · 61 chunks** | Realistic SaaS support knowledge base in `knowledge/` |

These are dev-set numbers. The eval set is small and the retrieval weights were tuned
on it — treat them as a regression gate, not a claim about arbitrary corpora.

## Architecture

```mermaid
flowchart LR
  U[Browser UI] -->|POST /api/chat| S[HTTP server]
  S --> R[Hybrid retriever]
  R --> B[BM25 index]
  R --> V[(Hash / OpenAI vectors)]
  R --> E[Evidence + coverage + heading scores]
  R --> P[Prompt builder with numbered sources]
  P --> M[Chat model\nOpenAI-compatible or offline]
  M -->|SSE tokens + citations| U
  S --> G[Eval harness\n24 golden cases]
  G -->|hit@5, MRR, citation@1, refusal| U
```

### How ranking works

Each candidate chunk is scored on six signals and blended with fixed weights
(`src/retrieval.ts`):

| Signal | Weight | Purpose |
| --- | ---: | --- |
| BM25 | 30% | Exact term overlap — the strongest signal for support text |
| Vector cosine | 18% | Semantic recall (deliberately down-weighted for the local hash embedder, see below) |
| Evidence | 18% | Does the chunk actually contain the distinctive terms of the question? |
| Heading match | 16% | Chunk sits under the section the question is about |
| Query coverage | 10% | Fraction of question terms present in the chunk |
| Exact phrase | 8% | Whole-phrase bonus for multi-word questions |

The vector weight is low **on purpose** in this build: `LocalHashEmbedder` is a
deterministic feature-hashing embedder that runs offline. Its cosine scores are noisy
(it can rank unrelated text at 1.0), so the blend leans on lexical and evidence signals.
With a real embedding model (`EMBEDDER=openai`) raise the vector weight — the ranking
function takes weights as a parameter, so this is a one-line change.

## Quick start

Requires **Node.js >= 22.18** (built-in TypeScript type-stripping, no build step).

```bash
git clone https://github.com/quochungledev/rag-chat-starter.git
cd rag-chat-starter

# fully offline: deterministic embeddings + extractive answers
npm start                       # http://127.0.0.1:5175

# or with a real model + embeddings
export OPENAI_API_KEY=sk-...
export EMBEDDER=openai
export CHAT_MODEL=gpt-4o-mini
npm start
```

The app seeds itself from `knowledge/` on first boot. Try:

> What uptime SLA does Enterprise include?

![Evidence rail](docs/screenshot.png)

You should get a short answer, four ranked citations, and the evidence meters that
justify each one.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5175` | HTTP port |
| `HOST` | `127.0.0.1` | Bind address |
| `EMBEDDER` | `local` | `local` (offline hash) or `openai` |
| `EMBEDDING_MODEL` | `text-embedding-3-small` | Used when `EMBEDDER=openai` |
| `CHAT_MODEL` | `gpt-4o-mini` | Generation model |
| `OPENAI_API_KEY` | — | Enables real LLM + embeddings; otherwise offline extractive mode |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Any OpenAI-compatible endpoint |
| `TOP_K` | `4` | Chunks retrieved per question |
| `CHUNK_SIZE` / `CHUNK_OVERLAP` | `900` / `150` | Chunking window (chars) |
| `DATA_FILE` | `data/index.json` | Persisted index path |
| `KNOWLEDGE_DIR` | `knowledge` | Seed documents loaded on first boot |

## HTTP API

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| `GET` | `/` | — | Dashboard UI |
| `GET` | `/api/health` | — | `{ ok, docs, chunks, embedder }` |
| `GET` | `/api/sources` | — | `[{ source, chunks }]` |
| `GET` | `/api/overview` | — | Docs, chunks, retrieval mode, sources, latest eval report |
| `POST` | `/api/eval` | — | Re-runs the golden-set evaluation |
| `POST` | `/api/ingest` | `{ source, text }` | `{ added, docs, chunks }` |
| `POST` | `/api/chat` | `{ message }` | SSE: `context` → `token*` → (`degraded`?) → `final` |
| `POST` | `/api/reset` | — | `{ ok: true }` |

`/api/chat` streams Server-Sent Events:

```text
event: context
data: {"citations":[{"ref":1,"source":"sla.md","score":0.866,"vectorScore":0.99,"lexicalScore":1,"coverage":1,"evidence":1,"snippet":"..."}]}

event: token
data: {"value":"Enterprise includes a 99.9% monthly uptime SLA [1]."}

event: final
data: {"citations":[...],"ms":4}
```

If the model call fails mid-stream, the server emits `event: degraded` and finishes the
answer extractively from the top chunk, so the user still gets a cited reply.

## Evaluation harness

`src/evaluation.ts` defines the golden set. Each case declares the question, the document
a human would cite, and the key terms that must appear in the retrieved context:

```ts
{ id: "enterprise-sla", question: "What uptime SLA does Enterprise include?",
  source: "sla.md", terms: ["99.9%", "enterprise"] }
```

Negative cases have `source: null` and expect a refusal. The abstention rule is explicit
and auditable: refuse when the best chunk scores `< 0.5` or its evidence `< 0.25`.

Metrics reported per run: hit@k, MRR, citation@1, answer coverage (all key terms present
in top-k), refusal accuracy, and p50/p95 retrieval latency. `/api/eval` re-runs it in
process; CI runs the same harness through `npm test`.

## Design decisions

- **No vector DB.** 61 chunks fit in memory; brute-force cosine is ~1 ms and keeps the
  whole retrieval path readable. The store interface is small enough to swap for
  pgvector/sqlite-vec later.
- **Citations are first-class.** `context` is streamed before tokens, so the UI can render
  sources while the answer is still generating, and every claim is attributable.
- **Refuse rather than bluff.** Support bots that invent refund policies are worse than
  useless. The refusal threshold is a product decision, not a prompt hope.
- **Offline-first.** The demo must work on a plane and in CI without secrets; a real
  provider is an env var away.

## Limitations

- Weights were tuned on a 24-case dev set; a larger, adversarial eval set is the next step.
- One negative case (`Which cryptocurrencies do you accept?`) is a near-miss: `billing.md`
  mentions payment methods and clears the evidence threshold, so the bot answers instead
  of refusing. It is reported honestly in the dashboard (75%, not 100%).
- The hash embedder is for offline demos, not semantic quality. Use `EMBEDDER=openai`
  and raise the vector weight for production-like retrieval.
- Single-process JSON persistence; no auth, rate limiting, or multi-tenant isolation.

## Project structure

```
src/
  config.ts      env parsing
  text.ts        normalize, tokenize, chunk, stable ids
  embed.ts       local hashing + OpenAI embedders
  store.ts       vector store, cosine, JSON persistence
  retrieval.ts   BM25 + hybrid scoring + evidence
  rag.ts         ingest / retrieve / prompt building
  evaluation.ts  golden set + metrics
  llm.ts         streaming client + extractive offline model
  server.ts      HTTP + SSE + overview
  ui.ts          dashboard (single page, no build step)
knowledge/       11 seed documents (plans, refunds, SLA, security, …)
test/            node:test suites
```

## Testing

```bash
npm test          # node --test test/*.test.ts
npx tsc --noEmit  # typecheck
```

Covers chunking, embeddings, cosine ranking, hybrid retrieval, eval metrics, prompt
grounding, and an end-to-end HTTP test that ingests a document and asserts a cited SSE
answer.

## License

MIT © quochungledev
