# Grounded — a citation-first RAG support copilot

**Drop in support docs, ask a real question, get an answer that cites the exact
chunks it used — plus the retrieval benchmarks, evidence meters, traces, and the
eval gate that show whether it is actually good.**

[![CI](https://github.com/quochungledev/rag-chat-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/quochungledev/rag-chat-starter/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.18-3c873a.svg)](https://nodejs.org)
[![deps](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen.svg)](package.json)
[![tests](https://img.shields.io/badge/tests-59%20passing-2ea44f.svg)](test)

![Grounded support copilot](docs/screenshot.png)

## What this is

A production-shaped RAG application that runs end-to-end in one process, and the
measurements that keep it honest:

- **Six ranking profiles, compared, not asserted** — BM25, hashed dense, fitted
  TF-IDF sparse, and three fusion variants including a cross-encoder-proxy
  reranker. The shipped profile is picked by `npm run sweep`, not by vibes.
- **Citation-first answers** — citations stream before tokens, so every reply
  traces to a source, chunk, score, and per-signal breakdown.
- **Ablations with p50 latency** — retrieval, chunking, and rerank strength are
  each ablated on the same corpus; the tables below are `npm run bench` output.
- **A CI gate, not a README claim** — `npm run eval` pins hit@5, MRR, cite@1,
  coverage, and refusal to `eval-baseline.json` and fails the build on regression.
- **Refuse rather than bluff** — weak retrieval triggers an explicit refusal;
  the 25% that still slips is documented in [docs/FAILURES.md](docs/FAILURES.md).
- **Ingest-time input hardening** — prompt-injection uploads are quarantined
  before they enter the index, and PII is redacted before it reaches a trace.
- **Works offline** — deterministic hash embeddings and an extractive composer.
  `OPENAI_API_KEY` swaps in a real model without touching the retrieval path.
- **Zero runtime dependencies** — `node:http`, `fetch`, `node:test` only.

## Measured retrieval quality

`npm run bench` — no API key, no network, deterministic. `verbatim` = 20 golden
questions; `paraphrase` = 16 customer-voice questions that deliberately avoid
document vocabulary.

| Ranking system | v hit@5 | v MRR | v cite@1 | p hit@5 | p MRR | p cite@1 | p50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| BM25 only | 100% | 1.00 | 100% | 100% | 0.84 | 75% | 1.4 ms |
| Hashed dense only | 100% | 0.97 | 95% | 88% | 0.74 | 63% | 1.3 ms |
| TF-IDF sparse only | 100% | 1.00 | 100% | 100% | 0.90 | 81% | 1.3 ms |
| Hybrid · hashed vector | 100% | 1.00 | 100% | 100% | 0.85 | 75% | 1.2 ms |
| Hybrid · TF-IDF | 100% | 1.00 | 100% | 100% | 0.88 | 81% | 1.2 ms |
| **Hybrid · TF-IDF + rerank (shipped)** | **100%** | **1.00** | **100%** | **100%** | **0.96** | **94%** | **1.4 ms** |

The interesting failure is lexical: BM25 finds the right *document* on every
paraphrase but ranks the wrong *section* first 25% of the time. Dense retrieval
loses whole documents (88%). Fitting IDF on the corpus (TF-IDF) plus a rerank
over a 20-chunk pool moves paraphrase top-1 from 75% → 94% for +0.1 ms.

### Chunking ablation

Same docs, same weights, only the cut changes; rerank off so the cut is isolated.

| Strategy | chunks | v hit@5 | v MRR | p hit@5 | p MRR |
| --- | ---: | ---: | ---: | ---: | ---: |
| fixed | 20 | 100% | 1.00 | 100% | 0.89 |
| sentence | 15 | 100% | 0.97 | 100% | 0.87 |
| **heading** | **61** | **100%** | **1.00** | **100%** | **0.88** |

Fixed windows win on raw MRR here because the corpus is short. Heading chunking
is shipped anyway: it keeps a whole policy section intact, which is what makes
citations readable and refusal honest at scale.

### Rerank strength sweep (`npm run sweep`)

`alpha` blends the reranker with the first-stage score. The default is the last
point on the plateau, not the peak of a noisy curve:

| alpha | dev MRR | dev top-1 | held-out MRR | held-out top-1 |
| ---: | ---: | ---: | ---: | ---: |
| 0.00 | 0.927 | 88% | 0.960 | 95% |
| 0.10–0.30 | 0.958 | 94% | 1.000 | 100% |
| 0.40–0.60 | 0.896 | 81% | 1.000 | 100% |
| 0.70–1.00 | 0.875 | 81% | 1.000 | 100% |

Dev and held-out disagree above 0.3 — the reranker overfits its dev set. 0.3 is
the widest margin before the dev top-1 drops 13 points.

### Golden set + guardrails (shipped config)

| cases | answerable | hit@5 | MRR | cite@1 | coverage | refusal | p50 | p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 24 | 20 | 100% | 1.00 | 100% | 100% | 75% | 1.7 ms | 2.2 ms |

| Guardrail | Result |
| --- | --- |
| Prompt injection | 5/5 hostile uploads quarantined · 0/11 policy docs falsely flagged |
| PII redaction | secret, email, card, phone each redacted once · policy numbers untouched |

Corpus: **11 documents · 61 chunks**. The one failing golden case is `crypto`
(a negative that gets answered); three paraphrases are falsely refused. Both are
tabulated with scores in [docs/FAILURES.md](docs/FAILURES.md) instead of tuned away.

### Multi-turn follow-ups (deterministic rewrite + eval)

Real support chats are follow-up fragments — *"and monthly?"*, *"does it include
SSO?"* — that carry no subject of their own. Retrieved as-is they return noise.
`src/dialog.ts` detects the follow-up shape (cue word, anaphora, or short
fragment), fuses it with the previous *standalone* question, and retrieves on
both; no second model call, no extra latency, unit-testable. A post-retrieval
check refuses a rewrite when the new constraint never appears in the evidence.
`npm run bench` scores the rewrite against naive retrieval on a fixed suite:

| metric | naive | fused |
| --- | ---: | ---: |
| hit@1 | 58% | **100%** |
| hit@5 | 75% | **100%** |
| negative refusals | 0/2 | **2/2** |
| rewrites applied | — | 14/14 |
| p50 | — | 2.7 ms |

Two off-topic follow-ups (*"what about a mobile app?"*, *"crypto?"*) that naive
retrieval happily answers are correctly refused once the new turn is required to
appear in the evidence.

### HNSW when the corpus is not 61 chunks (`npm run bench:scale`)

| vectors | build | recall@10 | distances/query | p50 HNSW | p50 exact |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 500 | 86 ms | 99.6% | 447 | 0.07 ms | 0.07 ms |
| 2,000 | 367 ms | 92.1% | 757 | 0.12 ms | 0.36 ms |
| 8,000 | 1.75 s | 76.1% | 917 | 0.19 ms | 1.64 ms |

Below ~2k vectors a linear scan is faster in absolute terms. What scales is the
distance count: a bounded beam per query instead of the whole corpus. At 8k the
default beam under-recalls, so `efSearch` is a dial: 89% recall at 128, 96% at
256 — [docs/DESIGN.md](docs/DESIGN.md) has the full table and the Algorithm-4 bug
that was fixed to get there. The shipped demo keeps the exact store.

## Product tour

![Grounded demo](docs/demo.gif)

| Evaluations | Traces |
| --- | --- |
| ![Evaluation dashboard](docs/evaluations.png) | ![Query traces](docs/traces.png) |

The Evaluations screen renders the ablation, the chunking ablation, the golden
set, the multi-turn follow-up suite, and the input-guardrail panel. Traces show
the last 200 questions with chosen source, first-stage vs final score, latency,
tokens, and operator votes.

`npm run report` renders the same numbers as a single self-contained page —
[docs/report.html](docs/report.html) — for sharing without booting the server.

![Source management](docs/sources.png)

## Architecture

![Grounded architecture](docs/architecture.svg)

```text
knowledge/*.md
  → heading-aware chunking (fixed | sentence | heading, ablatable)
  → injection scan → quarantine or index
  → TF-IDF / hashed vector / OpenAI embeddings
  → six-signal fusion → rerank pool of 20
  → numbered context blocks
  → streamed grounded answer + citations (PII-redacted traces)
  → golden + paraphrase suites → eval gate in CI
  → ablation + chunking + HNSW benchmarks
```

### How ranking works

Six signals, fixed weights (`src/retrieval.ts`), then an optional rerank pass:

| Signal | Weight | Purpose |
| --- | ---: | --- |
| BM25 | 30% | Exact term overlap — strongest for support text |
| Vector cosine | 18% | Semantic recall (TF-IDF sparse shipped; down-weight hashed) |
| Evidence | 18% | Concept-group coverage of the distinctive question terms |
| Heading match | 16% | Is the chunk under the section the question is about? |
| Query coverage | 10% | Fraction of question terms present in the chunk |
| Exact phrase | 8% | Whole-phrase bonus for multi-word questions |

The two synonym tables are the subtle part: `EXPANSIONS` widens the query for
recall, `EQUIVALENTS` defines strict concept groups for the evidence gate. Mixing
them broke refusal on negatives — see [docs/FAILURES.md §2](docs/FAILURES.md).

## Quick start

Requires **Node.js >= 22.18** (built-in type stripping, no build step).

```bash
git clone https://github.com/quochungledev/rag-chat-starter.git
cd rag-chat-starter

npm start                          # offline: hash embeddings + extractive answers
# or
export OPENAI_API_KEY=sk-... EMBEDDER=openai CHAT_MODEL=gpt-4o-mini
npm start
```

Try: *Do Enterprise plans include SSO, and what uptime SLA do they get?*

## Benchmark and tests

```bash
npm test           # 59 tests: chunking, TF-IDF, HNSW, rerank, guard, dialog, retrieval, eval, HTTP/SSE
npm run typecheck  # tsc --noEmit
npm run bench      # ablation + chunking + golden set + follow-ups + guardrails
npm run report     # self-contained docs/report.html (shareable eval page)
npm run sweep      # rerank alpha sweep, dev vs held-out
npm run bench:scale# HNSW vs exact scan at 500 / 2k / 8k vectors
npm run eval       # regression gate against eval-baseline.json
```

CI runs typecheck, tests, the eval gate, and both benchmarks on Node 22 and 24.

## HTTP API

| Method | Path | Body | Returns |
| --- | --- | --- | --- |
| `GET` | `/` | — | Dashboard UI |
| `GET` | `/api/health` | — | `{ ok, docs, chunks, embedder }` |
| `GET` | `/api/sources` | — | `[{ source, chunks }]` |
| `GET` | `/api/overview` | — | Docs, chunks, rerank weight, chunking, guard, eval, ablation |
| `POST` | `/api/eval` | — | Re-runs the golden set and ablation |
| `POST` | `/api/ingest` | `{ source, text }` | `{ added, docs, chunks, poisoned }` |
| `DELETE` | `/api/documents?source=…` | — | Removes every chunk for that source |
| `POST` | `/api/chat` | `{ message, sessionId? }` | SSE: `context` → `token*` → `usage` → (`degraded`?) → `final` |
| `GET` | `/api/conversations/:id` | — | Stored turns for a session (TTL 1h, max 8 turns) |
| `GET` | `/api/traces` | — | Last 200 answer traces (PII-redacted) |
| `POST` | `/api/feedback` | `{ id, verdict }` | Updates the trace, returns counters |
| `POST` | `/api/reset` | — | Clears traces, counters, and conversations |
| `GET` | `/api/metrics` | — | Prometheus text format (incl. `grounded_rewrites_total`, `grounded_estimated_cost_usd_total`) |

`context` arrives before tokens so the UI renders citations while the answer
streams:

```text
event: context
data: {"citations":[{"ref":1,"source":"refunds.md","score":0.79,...}],"traceId":"t1","sessionId":"c1","standalone":"How long do annual subscribers have to request a refund?","rewritten":false,"reason":"first turn","suppressed":null}
event: token
data: {"value":"Annual subscribers can request a refund within 30 days..."}
event: usage
data: {"retrievalMs":1.7,"generationMs":12.4,"promptChars":812,"answerChars":96,"estTokensIn":203,"estTokensOut":24,"costUsd":0.000044,"metered":false}
event: final
data: {"citations":[...],"ms":4}
```

Send the returned `sessionId` on the next turn and a bare follow-up
(*"and monthly?"*) is rewritten against the previous standalone question — see
`standalone`, `rewritten`, and `reason` in the `context` event. Costs are
estimated from character counts at `PRICE_INPUT_PER_MTOK` (default 0.15) and
`PRICE_OUTPUT_PER_MTOK` (default 0.6); `metered` is true only when a real key is
configured.

If the model call fails mid-stream the server emits `event: degraded` and finishes
extractively from the top chunk.

## Evaluation harness

`src/evaluation.ts` holds both suites; `scripts/eval-gate.ts` pins the results.
Each golden case declares the question, the human-agreed source, and the terms
that must appear:

```ts
{ id: "enterprise-sla", question: "What uptime SLA does Enterprise include?",
  source: "sla.md", terms: ["99.9%", "enterprise"] }
```

Negatives have `source: null` and expect a refusal:

```ts
refuse = (hit.firstStageScore ?? hit.score) < 0.5 || hit.evidence < 0.25
```

Metrics: hit@k, MRR, citation@1, answer coverage, refusal accuracy, p50/p95. The
same `passesEvidenceGate` predicate backs both the offline suite and the live
`composeContext`, so the refusal you measure is the refusal that ships. A third
suite, `runFollowUpSuite`, scores the dialogue rewriter (naive vs fused) on 14
follow-ups including two must-refuse negatives.

## Design decisions

- **No vector DB at demo scale.** 61 chunks fit in memory; exact cosine is ~1 ms.
  The store interface is small; HNSW and pgvector/sqlite-vec are drop-in later.
- **Measure the trick you sell.** Ablation, chunking, sweep, HNSW, and the eval
  gate are product surfaces, not README decorations.
- **Citations first, tokens second.** `context` is streamed before generation.
- **Refuse > bluff.** A support bot that invents refund policy is worse than one
  that says "I don't know".
- **Offline-first.** Deterministic in CI and on a plane; hosted models are one
  env var away.

## Limitations

- Small, tuned eval sets — a regression gate, not a general claim.
- `crypto` false-accept and three false refusals remain; see
  [docs/FAILURES.md](docs/FAILURES.md) for the numbers and the rejected fixes.
- Hash embedder is not semantic; use `EMBEDDER=openai` for real cosine.
- Dialogue rewriting is heuristic, not a model call: a true topic change that
  reuses known words can still be fused (see [docs/FAILURES.md §7](docs/FAILURES.md)).
  Cost figures are character-count estimates, not billed usage.
- Single-process JSON persistence; no auth, rate limiting, or tenancy.

## Project structure

```text
src/
  config.ts      env parsing (chunk strategy, vector signal, rerank)
  text.ts        normalize, tokenize, stable ids
  chunking.ts    heading | sentence | fixed planners
  embed.ts       local hashing + OpenAI embedders
  tfidf.ts       fitted sparse index
  store.ts       vector store, cosine, JSON persistence
  retrieval.ts   BM25 + six-signal fusion + concept evidence
  rerank.ts      cross-encoder proxy over a candidate pool
  hnsw.ts        HNSW graph (M, efConstruction, efSearch)
  guard.ts       injection scan + PII redaction
  dialog.ts      multi-turn follow-up detection + query fusion
  rag.ts         ingest / retrieve / prompt building
  evaluation.ts  golden set, paraphrase suite, ablation, metrics
  llm.ts         streaming client + multi-clause extractive composer
  server.ts      HTTP + SSE + traces + feedback + metrics
  ui.ts          dashboard (single page, no build step)
scripts/
  bench.ts       ablation + chunking + golden set + guardrails
  sweep.ts       rerank alpha, dev vs held-out
  bench-scale.ts HNSW vs exact at 500 / 2k / 8k
  report.ts      generates the shareable docs/report.html
  eval-gate.ts   CI regression gate
knowledge/       11 seed documents
docs/            DESIGN.md, FAILURES.md, screenshots, architecture
test/            59 tests
```

## Deploy

```bash
docker build -t grounded . && docker run -p 5175:5175 grounded
```

`render.yaml` is included for a one-click Render deploy. Free plan has ephemeral
storage, so the index rebuilds from `knowledge/` on boot.

## License

MIT © quochungledev
