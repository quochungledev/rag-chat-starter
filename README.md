# Grounded — a citation-first RAG support copilot

**Drop in support docs, ask a real question, get an answer that cites the exact chunks it used — plus the retrieval benchmarks, evidence meters, traces, and operator feedback loop that show whether it is actually good.**

[![CI](https://github.com/quochungledev/rag-chat-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/quochungledev/rag-chat-starter/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.18-3c873a.svg)](https://nodejs.org)
[![deps](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen.svg)](package.json)

![Grounded support copilot](docs/screenshot.png)

## What this is

A small but production-shaped RAG application that runs end-to-end in one process:

- **Hybrid retrieval with an honest ablation** — BM25, hashed-vector cosine, heading match, query coverage, evidence, and phrase bonus are fused into one ranker. The repo measures hybrid against BM25-only and dense-only instead of asserting it is better.
- **Citation-first answers** — citations are streamed before tokens, so every reply can be traced to a source, chunk, score, and per-signal breakdown.
- **Two evaluation suites** — 24 golden cases (20 answerable + 4 traps) and 16 customer-voice paraphrases. The second suite deliberately avoids document vocabulary to catch keyword-only wins.
- **Operator feedback loop** — every answer gets a trace id; useful / flagged votes are stored on the trace and exported as Prometheus counters.
- **Evidence dashboard** — Playground, Evaluations, Sources, and Traces views in a single page with no build step.
- **Refuse rather than bluff** — weak retrieval triggers an explicit refusal instead of an invented answer.
- **Works offline** — deterministic hash embeddings and an extractive answer model. Add `OPENAI_API_KEY` for a real model without changing the retrieval path.
- **Zero runtime dependencies** — Node built-ins only: `node:http`, `fetch`, `node:test`.

## Measured retrieval quality

Reproduce the table with `npm run bench` — no API key, no network, deterministic output.

`verbatim` = the 20 answerable golden questions. `paraphrase` = 16 customer-voice questions such as “How do I get my money back if I paid for a whole year?”.

| Ranking system | verbatim hit@5 | verbatim MRR | verbatim cite@1 | paraphrase hit@5 | paraphrase MRR | paraphrase cite@1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| BM25 only | 100% | 1.00 | 100% | 100% | 0.84 | 75% |
| Dense only | 100% | 0.97 | 95% | 88% | 0.74 | 63% |
| **Hybrid (shipped)** | **100%** | **1.00** | **100%** | **94%** | **0.86** | **81%** |

The useful part is not that hybrid wins on the easy suite. It is that lexical search finds the right document but ranks the wrong section first on 25% of paraphrases, while dense retrieval misses some paraphrases entirely. Fusion puts the right chunk first 81% of the time instead of 75% or 63%.

Golden-set summary on the bundled corpus:

| Cases | Answerable | hit@5 | MRR | cite@1 | Answer coverage | Refusal | p50 | p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 24 | 20 | 100% | 1.00 | 100% | 100% | 75% | 1.3 ms | 2.0 ms |

Corpus: **11 documents · 61 chunks**. Only failing case: `crypto` (“Which cryptocurrencies do you accept?”). It is documented and shown in the dashboard instead of being tuned away.

## Product tour

![Grounded demo](docs/demo.gif)

| Evaluations | Traces |
| --- | --- |
| ![Evaluation dashboard](docs/evaluations.png) | ![Query traces](docs/traces.png) |

The Evaluations screen renders the ablation table and every golden case with rank, score, latency, and pass/fail. The Traces screen shows the last 200 questions with chosen source, score, latency, token count, and operator feedback.

Sources can be added or removed at runtime. The index and document counts update immediately:

![Source management](docs/sources.png)

## Architecture

![Grounded architecture](docs/architecture.svg)

```text
knowledge/*.md
  → heading-aware chunking
  → local hash embedding (or OpenAI embeddings)
  → six-signal hybrid ranker
  → numbered context blocks
  → streamed grounded answer + citations
  → traces, feedback, metrics
  → golden + paraphrase suites
  → ablation benchmark in CI
```

### How ranking works

Every candidate chunk is scored on six signals and blended with fixed weights (`src/retrieval.ts`):

| Signal | Weight | Purpose |
| --- | ---: | --- |
| BM25 | 30% | Exact term overlap — strongest for support text |
| Vector cosine | 18% | Semantic recall; down-weighted for the offline hash embedder |
| Evidence | 18% | Does the chunk contain the distinctive terms in the question? |
| Heading match | 16% | Is the chunk under the section the question is about? |
| Query coverage | 10% | Fraction of question terms present in the chunk |
| Exact phrase | 8% | Whole-phrase bonus for multi-word questions |

The vector weight is deliberately low in the offline build. `LocalHashEmbedder` is deterministic feature hashing; its cosine scores are noisy. With `EMBEDDER=openai`, raise the vector weight — the ranker accepts weights as a parameter.

## Quick start

Requires **Node.js >= 22.18** (built-in TypeScript type-stripping, no build step).

```bash
git clone https://github.com/quochungledev/rag-chat-starter.git
cd rag-chat-starter

# Fully offline: deterministic embeddings + extractive answers
npm start                    # http://127.0.0.1:5175

# Or with a real model + embeddings
export OPENAI_API_KEY=sk-...
export EMBEDDER=openai
export CHAT_MODEL=gpt-4o-mini
npm start
```

The app seeds itself from `knowledge/` on first boot. Try:

> Do Enterprise plans include SSO, and what uptime SLA do they get?

The offline composer answers both clauses, and the evidence rail shows the per-signal scores that produced the ranking.

## Benchmark and tests

```bash
npm test          # 25 tests: retrieval, eval metrics, extractive answers, HTTP/SSE
npm run typecheck # tsc --noEmit
npm run bench     # reproduce the ablation + golden-set tables
```

CI runs the same three commands on Node 22 and 24.

## HTTP API

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| `GET` | `/` | — | Dashboard UI |
| `GET` | `/api/health` | — | `{ ok, docs, chunks, embedder }` |
| `GET` | `/api/sources` | — | `[{ source, chunks }]` |
| `GET` | `/api/overview` | — | Docs, chunks, retrieval mode, sources, eval report, ablation |
| `POST` | `/api/eval` | — | Re-runs the golden-set evaluation and ablation |
| `POST` | `/api/ingest` | `{ source, text }` | `{ added, docs, chunks }` |
| `DELETE` | `/api/documents?source=…` | — | Removes every chunk for that source |
| `POST` | `/api/chat` | `{ message }` | SSE: `context` → `token*` → (`degraded`?) → `final` |
| `GET` | `/api/traces` | — | Last 200 answer traces |
| `POST` | `/api/feedback` | `{ id, verdict: "up" \| "down" }` | Updates the trace, returns counters |
| `GET` | `/api/metrics` | — | Prometheus text format |
| `POST` | `/api/reset` | — | Clears the in-memory index |

`/api/chat` streams Server-Sent Events. The `context` event arrives before the answer so the UI can render citations while tokens are still generating:

```text
event: context
data: {"citations":[{"ref":1,"source":"sso.md","score":0.743,...}],"traceId":"t1"}

event: token
data: {"value":"Availability: SAML 2.0 SSO is available..."}

event: final
data: {"citations":[...],"ms":4}
```

If the model call fails mid-stream, the server emits `event: degraded` and finishes extractively from the top chunk, so the user still gets a cited answer.

## Evaluation harness

`src/evaluation.ts` contains both suites. Each golden case declares the question, the document a human would cite, and the key terms that must appear in the retrieved context:

```ts
{ id: "enterprise-sla", question: "What uptime SLA does Enterprise include?",
  source: "sla.md", terms: ["99.9%", "enterprise"] }
```

Negative cases have `source: null` and expect a refusal. The abstention rule is explicit: refuse when the best chunk scores below `0.5` or its evidence falls below `0.25`.

Metrics per run: hit@k, MRR, citation@1, answer coverage, refusal accuracy, and p50/p95 retrieval latency. `/api/eval` re-runs them in process; the dashboard also caches the last run.

The **ablation** runs the same index through three profiles:

- `bm25` — lexical gate, no vectors.
- `vector` — dense cosine only.
- `hybrid` — all six signals with the adaptive gate.

`scripts/bench.ts` prints README-ready Markdown or `--json` output. CI runs it on every push, so a ranking regression cannot hide behind a green unit-test badge.

## Design decisions

- **No vector DB.** 61 chunks fit in memory; brute-force cosine is ~1 ms and keeps the retrieval path readable. The store interface is small enough to swap for pgvector or sqlite-vec later.
- **Citations are first-class.** `context` is streamed before tokens, so the UI can render sources while the answer is still generating.
- **Refuse rather than bluff.** A support bot that invents refund policies is worse than useless. The threshold is a product decision, not a prompt hope.
- **Measure the trick you are selling.** The ablation is part of the product, not a README-only claim.
- **Offline-first.** The demo works on a plane and in CI without secrets. A real provider is one env var away.

## Limitations

- The eval sets are small and the retrieval weights were tuned on them. Treat the numbers as a regression gate, not a claim about arbitrary corpora.
- `crypto` is a documented negative near-miss: `billing.md` mentions payment methods, so the evidence threshold is cleared and the bot answers. The dashboard reports 75% refusal rather than hiding it.
- The hash embedder is for offline demos. Use `EMBEDDER=openai` and raise the vector weight for production-like retrieval.
- Single-process JSON persistence; no auth, rate limiting, or multi-tenant isolation.
- 25 tests cover retrieval, ranking, evaluation, extractive answer composition, and the HTTP/SSE contract. They are not a substitute for a larger adversarial eval set.

## Project structure

```text
src/
  config.ts      env parsing
  text.ts        normalize, tokenize, chunk, stable ids
  embed.ts       local hashing + OpenAI embedders
  store.ts       vector store, cosine, JSON persistence
  retrieval.ts   BM25 + hybrid scoring + evidence
  rag.ts         ingest / retrieve / prompt building
  evaluation.ts  golden set, paraphrase suite, ablation, metrics
  llm.ts         streaming client + multi-clause extractive composer
  server.ts      HTTP + SSE + traces + feedback + metrics
  ui.ts          dashboard (single page, no build step)
knowledge/       11 seed documents (plans, refunds, SLA, security, …)
scripts/bench.ts reproducible README benchmark
test/            node:test suites
```

## Deploy

```bash
docker build -t grounded .
docker run -p 5175:5175 grounded
```

`render.yaml` is included for a one-click Render deploy. The free plan uses ephemeral storage, so the index is rebuilt from `knowledge/` on boot. Set `OPENAI_API_KEY` only if you want hosted embeddings and generation; the app runs fully offline without it.

## License

MIT © quochungledev
