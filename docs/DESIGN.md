# Design notes — how Grounded retrieves, reranks, abstains, and proves it

This is the engineering log behind the numbers in the README. Every claim here is
reproducible offline with `npm run bench`, `npm run sweep`, and `npm run bench:scale`.

---

## 1. Shape of the problem

A support copilot has a different failure economy from a search box:

| Failure | Cost |
| --- | --- |
| Confidently cites the wrong policy page | Very high — the user acts on it |
| Says "I don't know" when the answer exists | Medium — annoying, recoverable |
| Invents a policy | Unacceptable |

So every stage is tuned toward *precision-first* retrieval and an explicit refusal
path. The eval suites encode this: 20 answerable questions and 4 questions that
the corpus cannot answer at all.

## 2. Pipeline

```text
ingest:  markdown → injection scan → chunk (heading/sentence/fixed) → embed → store
query:   question → synonym expansion → BM25 + TF-IDF sparse + hash-dense + evidence
                    + heading + coverage + phrase  → fuse → gate → rerank pool → top-k
answer:  numbered context blocks → stream citation event → tokens (or extractive fallback)
observe: trace (PII-redacted) → feedback → Prometheus counters → eval gate in CI
```

Chunking, fusion, gating and reranking each have a switch so the same corpus can be
re-scored under different configurations — that is what makes the tables ablations
instead of screenshots.

## 3. Chunking

Three strategies live in `src/chunking.ts`:

- `heading` — split on markdown headings, keep the heading trail in the chunk
  ("Acme Cloud plans > Team"). Prices and SLA numbers stay attached to their
  section instead of being diluted by the rest of the document.
- `sentence` — pack whole sentences, headings stripped, one sentence of overlap.
- `fixed` — character windows on paragraph boundaries.

Measured (`npm run bench`, rerank off so the cut is the only variable):

| Strategy | chunks | verbatim hit@5 | verbatim MRR | paraphrase hit@5 | paraphrase MRR |
| --- | ---: | ---: | ---: | ---: | ---: |
| fixed | 20 | 100% | 1.00 | 100% | 0.89 |
| sentence | 15 | 100% | 0.97 | 100% | 0.87 |
| heading | 61 | 100% | 1.00 | 100% | 0.88 |

Honest read: on an 11-document corpus, hit@5 saturates for every strategy — any
chunking works when the whole corpus fits in the candidate pool. What changes is
*rank quality* (MRR) and what the context block looks like to the model. Heading
chunks are shipped because (a) they give the citation trail that the UI and the
prompt both rely on, and (b) they keep sections small, which is what still matters
at 10k+ documents where hit@5 stops being free.

## 4. Two vector signals, both measured

The offline build ships a deterministic `LocalHashEmbedder` (feature hashing,
512 dims). It is fast and dependency-free, and its cosine scores are noisy —
which is exactly why the ablation includes it.

`src/tfidf.ts` adds a learned sparse index: vocabulary and IDF are fitted from the
corpus, so rare policy terms ("saml", "aes-256", "soc 2") get their real weight
instead of colliding with unrelated tokens in a hash bucket. Scoring is an
inverted-index dot product, so query cost scales with matching postings.

Paraphrase suite (`16` customer-voice questions), single-signal rows:

| Signal | hit@5 | MRR | cite@1 |
| --- | ---: | ---: | ---: |
| Hashed dense only | 88% | 0.74 | 63% |
| TF-IDF sparse only | 100% | 0.90 | 81% |
| BM25 only | 100% | 0.84 | 75% |

The three signals fail differently, which is the whole argument for fusion:
BM25 finds the document but ranks the wrong section first on a quarter of
paraphrases; dense recall misses some paraphrases outright; TF-IDF alone is the
strongest single signal here but still tops out at 81% top-1.

### Query expansion belongs to both signals

The synonym table in `src/retrieval.ts` (`invite → seat/member`, `money → refund`,
`down → status/outage`) was already feeding BM25. It now also feeds the TF-IDF
query, which fixed the classic failure: *"How many people can I invite to my
workspace?"* only matched a chunk that says "20 seats" after expansion reached the
sparse signal. Expansion alone recovers hit@5; the reranker is what lifts top-1
from 81% to 94%.

## 5. Fusion, gate, and why the weights look conservative

Weights (`DEFAULT_WEIGHTS`): BM25 30% · vector 18% · evidence 18% · heading 16% ·
coverage 10% · phrase 8%. The vector share is deliberately small: the offline
embedder is weak, and the shipped config reallocates the "vector" share to the
learned TF-IDF backend (`VECTOR_SIGNAL=sparse`) rather than raising the weight.
With hosted embeddings, raise `vector` — the ranker takes weights as a parameter.

The relevance gate (`adaptive`) is a floor on *lexical* relevance with one escape
hatch: a decisively high dense score can pass without literal term overlap. That
is what lets "my money back" reach the refund policy without lowering the bar for
unrelated questions.

## 6. Stage two: a cross-encoder proxy with a measured blend weight

A real cross-encoder scores `(query, passage)` jointly. Shipping one means a model
download, so `src/rerank.ts` approximates the same idea with signals that only
exist *given both texts*:

- **proximity** — how tightly the question's terms cluster in the passage,
  `coverage × 1/(1 + span/8)`, so "Team includes 20 seats" beats a chunk that
  mentions "seats" and "plan" 400 characters apart.
- **bigram** — order-preserving adjacent bigrams ("money back", "rate limit").
- **identifiers** — numeric and policy tokens (`99.9%`, `$49`, `tls 1.3`, `soc 2`) — the
  part of a support answer people actually quote.
- **heading** — agreement between the question and the section trail.

Two bugs found by the tests and fixed, both worth recording because they show why
this is measured rather than asserted:

1. Passage words were never plural-folded, so a query for "seat" could not match
   "seats". Proximity and bigram were silently dead for exactly the queries the
   reranker was supposed to help.
2. Proximity scored span alone, which rewarded chunks with *one* matching term.
   It is now coverage-weighted.

### Tuning alpha instead of eyeballing it

Final score = `alpha × firstStage + (1 − alpha) × rerank`. `npm run sweep` measures
every alpha on the 16-case paraphrase split (dev) and re-checks the 20 golden
questions (held out):

| alpha | dev hit@5 | dev MRR | dev top-1 | held-out hit@5 | held-out MRR | held-out top-1 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.00 | 100% | 0.927 | 88% | 100% | 0.960 | 95% |
| 0.10 | 100% | 0.958 | 94% | 100% | 1.000 | 100% |
| 0.20 | 100% | 0.958 | 94% | 100% | 1.000 | 100% |
| **0.30 (shipped)** | **100%** | **0.958** | **94%** | **100%** | **1.000** | **100%** |
| 0.40 | 100% | 0.896 | 81% | 100% | 1.000 | 100% |
| 0.60 | 100% | 0.896 | 81% | 100% | 1.000 | 100% |
| 0.80 | 100% | 0.875 | 81% | 100% | 1.000 | 100% |
| 1.00 (no rerank) | 100% | 0.875 | 81% | 100% | 1.000 | 100% |

0.30 is the last point on the dev plateau before top-1 drops 13 points, and the
held-out column is perfect at every setting below 1.0. Going lower gives the
reranker more authority with no measurable gain; going higher throws away the
13-point top-1 improvement for nothing.

## 7. Abstaining without breaking legit paraphrases

Refusal rule: refuse when `firstStageScore < 0.5` **or** `evidence < 0.25`.

`firstStageScore` exists because a rerank multiplies final scores by `alpha`, so a
floor calibrated on the fused score cannot be applied to the blended score — the
first version of this rule reported 100% refusal accuracy only because every
answerable question also looked like noise. The reranker now records the
pre-blend score on each hit, and the gate reads that.

Why the evidential floor is 0.25 and not higher: the answerable paraphrases span
`evidence` 0.000–1.000 (e.g. "Where can I see if the platform is down right now?"
retrieves the right chunk with evidence 0.000 — every content word is a synonym).
Any floor above ~0.25 starts refusing correct answers. The remaining negative
near-miss (`crypto`) is documented in [FAILURES.md](FAILURES.md) with the
alternatives I measured and rejected.

## 8. HNSW, from scratch, and the bug that mattered

`src/hnsw.ts` implements Malkov & Yashunin's graph: layered greedy descent, a
best-first beam per layer, and neighbour selection. `M` and
`efConstruction` govern graph quality; `efSearch` is the query-time recall dial.

The first implementation used the naive "keep the `M` closest candidates"
pruning. On clustered data that collapses the graph: every node inside a dense
cluster prunes away the few cross-cluster bridges, and search can only reach one
cluster. Measured on 200 synthetic vectors: **25/200 nodes reachable, self-misses
49/200, recall@10 0.625**. After switching to the paper's Algorithm 4 heuristic
(keep a candidate only if it is closer to the query than to any already-selected
neighbour, then backfill), the same data gives **200/200 reachable, 0 self-misses,
recall@10 1.000**.

The fix matters beyond this repo: it is the difference between "HNSW works on
your demo vectors" and "HNSW works on embeddings", which are clustered by
construction.

Scaling behaviour (`npm run bench:scale`, 64 dims, 24 clusters, M=8, efC=48):

| vectors | build | recall@10 (ef=64) | distances/query | exact scan |
| ---: | ---: | ---: | ---: | ---: |
| 500 | 84 ms | 99.6% | 447 (−11%) | 500 |
| 2,000 | 362 ms | 92.1% | 757 (−62%) | 2,000 |
| 8,000 | 1,744 ms | 76.1% | 917 (−89%) | 8,000 |

At 8k vectors, `efSearch=256` restores recall@10 to 96.4% while touching 34% of
the corpus per query. The shipped demo keeps the exact scan because 61 chunks is
below the crossover point — the index is there for the day the corpus is not.

## 9. Guardrails at the boundary

Two independent problems, two independent answers (`src/guard.ts`):

- **Injection via retrieved text.** Retrieved text is not user input, so chat-side
  filtering cannot help. The scan happens at ingest: instruction-like uploads
  ("ignore previous instructions", `<system>` tags, commented instructions,
  long encoded blobs) are flagged, indexed for operator visibility, and skipped by
  retrieval. Measured: 5/5 hostile samples quarantined, 0/11 shipped policy
  documents falsely flagged — the rules are deliberately narrow because a false
  positive silently drops a real document.
- **PII in traces.** Traces are the most useful debugging tool and the easiest way
  to leak an email or key. Everything written to a trace goes through `redactPII`
  first. Measured: secret/email/card/phone each redacted once, while policy
  numbers (`99.9%`, `$49`, `2024-01-31`) pass through untouched.

## 10. How the eval is wired into CI

`npm test` checks behaviour; quality needs its own gate. `scripts/eval-gate.ts`
pins `eval-baseline.json` and fails the build when a metric drops past a
tolerance — exact for recall-style metrics, 0.01 for MRR, 0.05 for refusal
(4 negative cases means one flip is 0.25). Intentional changes re-pin with
`npm run eval:pin`. CI runs typecheck → tests → eval gate → both benchmarks on
Node 22 and 24.

## 11. Multi-turn dialogue: rewrite before you retrieve

Support conversations are follow-ups, not independent questions. "And monthly?",
"does it include SSO?", "what about Team?" each lack a subject; fed to the
retriever verbatim they score on scaffolding words and return noise. The
chemistry here is deliberately unglamorous: instead of a second model call per
turn, `src/dialog.ts` runs three cheap detectors —

1. **cue lead** — starts with `and/also/what about/how much/is it/…`;
2. **anaphora** — a short question (≤14 words) containing `it/they/that/this/…`;
3. **fragment** — ≤5 words to begin with.

If any fires (and the question is not a long self-contained one, and not a
standalone yes/no that introduces its own subject), the turn is fused with the
previous *standalone* query: `fuse(previous, followUp)` capped at 320 chars so
the older intent cannot swamp BM25. The fused string is what gets retrieved;
the raw message is what gets shown back as "interpreted as …".

Two guards keep it honest:

- **Vocabulary guard.** A follow-up made only of terms the corpus has never seen
  ("what about a mobile app?") is a topic change, not a rewrite.
- **Evidence guard.** After retrieval, the *new* turn's content terms must appear
  in the top evidence. If fusion confidently retrieved the old topic but none of
  the new words are present, the turn is refused rather than answered off-topic.

Because it is deterministic, it is unit-tested directly (`test/dialog.test.ts`)
and scored as a first-class suite: `runFollowUpSuite` reports naive vs fused
hit@1/hit@5 and negative-refusal counts, and the eval gate can pin them. No
latency, no token cost, no key needed — which is the whole point of shipping the
retrieval story offline.

## 12. What I would do next

- Replace the hash embedder with a hosted model and re-tune `vector` weight; the
  fusion code already accepts the swap.
- Add a real cross-encoder and keep the alpha blending — the calibration and the
  sweep harness do not change.
- Grow the eval set to a few hundred cases with per-slice reporting (pricing,
  security, refunds) so a regression can name the slice it broke.
- Move the store behind the existing interface to pgvector when the corpus
  crosses roughly 50k chunks; HNSW parameters are already exposed.
