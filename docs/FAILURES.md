# Known failures and rejected fixes

Every number here was produced by the shipped code. Nothing in this file is an
estimate. Re-run with `npm run bench`, `npm run sweep`, and `npm run eval`.

The point of this file is the same as the point of the ablation table: a
retrieval system that only shows its wins is not evidence. These are the cases
the product currently gets wrong, the numbers behind them, and the fixes that
looked obvious and made things worse.

---

## 1. Golden set: 75% refusal (`crypto` is a false accept)

| case | question | top-1 source | first-stage score | evidence | verdict |
| --- | --- | --- | ---: | ---: | --- |
| `crypto` | Which cryptocurrencies do you accept? | `billing.md` | 0.612 | 0.455 | **answered** (should refuse) |

Why it slips: `billing.md` talks about payment methods, cards, and currencies in
the same section, so a question about crypto clears both gates (0.612 ≥ 0.5,
0.455 ≥ 0.25). There is no "we do not accept crypto" sentence to retrieve.

Why it stays: tightening either gate enough to catch this case breaks at least
six legitimate paraphrases (see §2). The dashboard reports `refusal 75%` instead
of hiding the miss.

## 2. Paraphrase suite: three false refusals

These are legitimate questions that the shipped configuration refuses, because
the customer's words do not occur in the documents.

| case | question (abridged) | first-stage score | evidence | what happens |
| --- | --- | ---: | ---: | --- |
| `p-backups` | How often do you back up my data? | — | 0.235 | refused (evidence < 0.25) |
| `p-api-calls` | Do you rate-limit API calls? | 0.481 | 0.235 | refused (score < 0.5) |
| `p-is-it-down` | Is your service down right now? | — | 0.200 | refused (evidence < 0.25) |

The rule is:

```ts
refuse = (hit.firstStageScore ?? hit.score) < 0.5 || hit.evidence < 0.25
```

`firstStageScore` is the fused score *before* the rerank bonus, so the gate
cannot be inflated by the reranker. Evidence is concept-group coverage: a chunk
only earns evidence for a question concept if it contains that concept's
strict paraphrase set (`EQUIVALENTS` in `src/retrieval.ts`), not merely a loose
keyword expansion.

### Why the two synonym tables exist

One table was not enough. With a single loose table used for evidence:

- `phone-support` (a genuine out-of-scope negative) started being *answered*
  because "phone" loosely matched "call" in the support docs.

So the tables were split:

- `EXPANSIONS` — loose, recall-only. Used to widen the BM25 / TF-IDF query.
- `EQUIVALENTS` — strict paraphrases. Used for coverage and evidence.

Result: four false refusals of real paraphrases were fixed, and `phone-support`
refuses again. The three cases above are what remains.

## 3. Rejected fixes, with the measurements that killed them

### 3a. Raise the evidence floor from 0.25 to 0.5

Would catch `crypto` (evidence 0.455). Breaks ≥ 6 legitimate paraphrases whose
evidence lands between 0.25 and 0.5. Net refusal accuracy drops. Rejected.

### 3b. Lower the score floor from 0.5 to 0.2

Would un-refuse `p-api-calls` (0.481) and `p-is-it-down`. But `mobile-app`
negative has evidence 0.218, so any floor at or below 0.20 lets an
out-of-scope question through as an answer. The margins overlap; there is no
threshold that separates all positives from all negatives on this corpus.
Rejected.

### 3c. Unknown-concept share as an abstention signal

Hypothesis: if most question concepts have document frequency 0, refuse.
Measured share of unknown concepts per case:

```text
NEG wordpress   1.00     p-is-it-down  1.00
p-invite        0.84     NEG phone     0.83
NEG mobile      0.78     p-yearly      0.71
pro-support     0.68     p-offline     0.66
NEG crypto      0.54     p-human       0.54
```

The signal does not separate the classes: a legitimate question
(`p-is-it-down`) scores 1.00 while the negative we want to catch (`crypto`)
scores 0.54. Recall-first term expansion also *raises* unknown share for true
paraphrases. Rejected — the `df = 0` gate would refuse real questions.

### 3d. Minimum answerable evidence = 0.000

i.e. "answer whenever anything matched". Refusal accuracy collapses to the
fraction of negatives that happen to retrieve nothing. Rejected.

## 4. HNSW at 8,000 vectors: 76% recall at the default beam

| vectors | recall@10 (efSearch 64) | distances/query | p50 |
| ---: | ---: | ---: | ---: |
| 500 | 99.6% | 447 | 0.07 ms |
| 2,000 | 92.1% | 757 | 0.12 ms |
| 8,000 | 76.1% | 917 | 0.19 ms |

Recall decays with N because `M = 8` and `efConstruction = 48` build a thin
graph over a clustered corpus with only 64 dims. The recall dial fixes it:

| efSearch @ 8k | recall@10 | distances/query |
| ---: | ---: | ---: |
| 16 | 43.3% | 350 |
| 32 | 60.0% | 553 |
| 64 | 76.1% | 917 |
| 128 | 89.3% | 1,582 |
| 256 | 96.4% | 2,685 |

Mitigations: raise `efSearch` (query-time, cheap), raise `M` to 16 (build-time,
memory), or use the exact store. The shipped demo runs 61 chunks on the exact
scan, where 100% recall costs ~1 ms, so the HNSW path is inert here by design.

## 5. Offline hash embedder is not a semantic model

`LocalHashEmbedder` is deterministic feature hashing. Its cosine scores gate
lexical overlap at best. Evidence: in the ablation, dense-only scores 88%
paraphrase hit@5 versus 100% for BM25 — the "semantic" arm is the weakest one
offline. The shipped weights down-weight vectors to 18% for this reason. Use
`EMBEDDER=openai` for real semantic retrieval and raise the vector weight.

## 6. Structural limitations

- **Small eval sets.** 24 golden + 16 paraphrase cases. The numbers are a
  regression gate, not a claim about arbitrary corpora. The weights were tuned
  on the dev paraphrases; the held-out column in `npm run sweep` exists to keep
  that honest.
- **Single process, JSON persistence.** No sharding, no concurrent writers
  beyond one event loop, index rebuilt from `knowledge/` on boot.
- **No auth, rate limiting, or multi-tenant isolation.** It is a demo server.
- **Extractive fallback.** Without `OPENAI_API_KEY` answers are composed from
  retrieved sentences, so phrasing quality is bounded by the documents.
- **Chunking is character-based with heading boundaries.** Tables and code
  blocks longer than `chunkSize` are split mid-row.

## 7. Multi-turn rewriting: what the heuristic still gets wrong

`src/dialog.ts` is a deterministic rewriter (cue word, anaphora, or ≤5-word
fragment), not a model call. That keeps it fast, free, and unit-testable, but it
has three honest failure modes:

- **Topic change that reuses known words.** A follow-up whose new terms all
  appear somewhere in the corpus is fused even if the user meant a fresh topic.
  The vocabulary guard only catches follow-ups made *entirely* of unseen terms
  (e.g. "what about a mobile app?"), so a true pivot phrased with in-corpus words
  can still inherit the previous turn.
- **Long questions that open with a cue word.** "How much …", "why …", and
  "when …" match the cue regex. Questions longer than 12 words are forced
  standalone, but a 9–12 word self-contained question that opens with a cue and
  contains an anaphor ("How much does it cost for a team…") is still rewritten.
- **Cost is an estimate.** The `usage` event multiplies character counts by a
  fixed 1 token ≈ 4 chars ratio and configurable per-million prices. It is a
  budgeting hint for the dashboard, not a match to the provider invoice; treat
  `metered: false` (offline) as zero-cost regardless of the printed figure.

Measured on the shipped suite, fusion is a clear win despite these edges:
hit@1 58% → 100%, and 2/2 off-topic negatives refused only after the rewriter
(naive retrieval refuses 0/2). The next step that would remove the first two
modes is a small classifier or an LLM rewrite behind the same interface — but
that trades the zero-latency, offline, deterministic property this demo exists
to show.
