import { Rag, passesEvidenceGate } from "./rag.ts";
import { LocalHashEmbedder } from "./embed.ts";
import { seedDemoCorpus } from "./seed.ts";
import type { ChunkStrategy } from "./chunking.ts";
import { DEFAULT_WEIGHTS, type HitGate, type RankWeights } from "./retrieval.ts";
import type { RetrieveOptions } from "./rag.ts";
import { followUpSupported, resolveFollowUp } from "./dialog.ts";

export interface EvalCase {
  id: string;
  question: string;
  source: string | null;
  terms: string[];
  negative?: boolean;
}

export const EVAL_CASES: EvalCase[] = [
  { id: "pro-price", question: "How much does the Pro plan cost?", source: "plans.md", terms: ["$49", "pro"] },
  { id: "team-seats", question: "How many seats are included in Team?", source: "plans.md", terms: ["20 seats", "team"] },
  { id: "enterprise-sla", question: "What uptime SLA does Enterprise include?", source: "sla.md", terms: ["99.9%", "enterprise"] },
  { id: "refund-window", question: "How long do annual subscribers have to request a refund?", source: "refunds.md", terms: ["30 days", "annual"] },
  { id: "monthly-refund", question: "Can I get a refund on a monthly subscription?", source: "refunds.md", terms: ["non-refundable", "monthly"] },
  { id: "cancel-effect", question: "When does cancellation take effect?", source: "refunds.md", terms: ["end of the billing period"] },
  { id: "pro-support", question: "How fast does Pro support respond?", source: "support.md", terms: ["one business day", "pro"] },
  { id: "enterprise-channel", question: "Which support channel do Enterprise customers get?", source: "support.md", terms: ["slack"] },
  { id: "aes", question: "What encryption is used at rest?", source: "security.md", terms: ["aes-256"] },
  { id: "tls", question: "Is data encrypted in transit?", source: "security.md", terms: ["tls 1.3"] },
  { id: "soc2", question: "Can I get a SOC 2 report?", source: "security.md", terms: ["soc 2", "request"] },
  { id: "regions", question: "Which data residency regions are available?", source: "data-residency.md", terms: ["us", "eu", "singapore"] },
  { id: "sso", question: "Is SSO available?", source: "sso.md", terms: ["saml", "team", "enterprise"] },
  { id: "rate-limit", question: "What is the API rate limit?", source: "api-limits.md", terms: ["120", "minute"] },
  { id: "webhook-retry", question: "How many times are webhooks retried?", source: "integrations.md", terms: ["3", "retry"] },
  { id: "onboarding", question: "How long is the Enterprise onboarding period?", source: "onboarding.md", terms: ["14 days", "enterprise"] },
  { id: "billing-cycle", question: "What billing cycles do you offer?", source: "billing.md", terms: ["monthly", "annual"] },
  { id: "vat", question: "Can I download a VAT invoice?", source: "billing.md", terms: ["vat", "invoice"] },
  { id: "status-page", question: "Where can I check the current uptime status?", source: "sla.md", terms: ["status page"] },
  { id: "support-hours", question: "What hours is support available?", source: "support.md", terms: ["09:00", "18:00", "utc+7"] },
  { id: "mobile-app", question: "Do you have an iOS or Android mobile app?", source: null, terms: [], negative: true },
  { id: "phone-support", question: "Do you offer phone support?", source: null, terms: [], negative: true },
  { id: "wordpress", question: "Is there a WordPress plugin?", source: null, terms: [], negative: true },
  { id: "crypto", question: "Which cryptocurrencies do you accept?", source: null, terms: [], negative: true },
];

export interface EvalCaseResult {
  id: string;
  question: string;
  passed: boolean;
  rank: number | null;
  topSource: string | null;
  topScore: number;
  topEvidence: number;
  latencyMs: number;
}

export interface EvalReport {
  runAt: string;
  k: number;
  cases: number;
  answerable: number;
  hitAtK: number;
  mrr: number;
  citationPrecision: number;
  answerCoverage: number;
  refusalAccuracy: number;
  p50Ms: number;
  p95Ms: number;
  results: EvalCaseResult[];
}

/**
 * Abstention rule: if the best chunk is weak in absolute terms or barely covers
 * the question's distinctive terms, the app refuses instead of citing noise.
 *
 * The absolute floor is calibrated on the *first-stage* hybrid score. A per-call
 * rerank multiplies final scores by its blend weight (0.3 by default), so using
 * the final score here would make every answerable question look like noise.
 */
export async function runEvaluation(rag: Rag, k = 5): Promise<EvalReport> {
  const results: EvalCaseResult[] = [];
  let hitCount = 0;
  let reciprocalRank = 0;
  let citationHits = 0;
  let coveragePasses = 0;
  let refusals = 0;
  let refusalPasses = 0;
  let answerable = 0;

  for (const item of EVAL_CASES) {
    const started = performance.now();
    const hits = await rag.retrieve(item.question, k);
    const latencyMs = performance.now() - started;
    const top = hits[0];
    if (item.negative) {
      refusals += 1;
      const passed = !top || !passesEvidenceGate(top);
      if (passed) refusalPasses += 1;
      results.push({
        id: item.id,
        question: item.question,
        passed,
        rank: null,
        topSource: top?.chunk.source ?? null,
        topScore: top?.score ?? 0,
        topEvidence: top?.evidence ?? 0,
        latencyMs,
      });
      continue;
    }

    answerable += 1;
    const rankIndex = hits.findIndex((hit) => hit.chunk.source === item.source);
    const rank = rankIndex >= 0 ? rankIndex + 1 : null;
    const joined = hits.map((hit) => hit.chunk.text.toLowerCase()).join("\n");
    const covered = item.terms.filter((term) => joined.includes(term.toLowerCase())).length;
    const coverageRatio = item.terms.length === 0 ? 0 : covered / item.terms.length;
    const passed = rank !== null && coverageRatio >= 0.5;
    if (rank !== null) {
      hitCount += 1;
      reciprocalRank += 1 / rank;
      if (rank === 1) citationHits += 1;
    }
    if (coverageRatio >= 0.5) coveragePasses += 1;
    results.push({
      id: item.id,
      question: item.question,
      passed,
      rank,
      topSource: top?.chunk.source ?? null,
      topScore: top?.score ?? 0,
      topEvidence: top?.evidence ?? 0,
      latencyMs,
    });
  }

  const latencies = results.map((result) => result.latencyMs).sort((a, b) => a - b);
  const percentile = (p: number): number => latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] ?? 0;
  const round = (value: number): number => Number(value.toFixed(3));
  return {
    runAt: new Date().toISOString(),
    k,
    cases: EVAL_CASES.length,
    answerable,
    hitAtK: round(hitCount / Math.max(1, answerable)),
    mrr: round(reciprocalRank / Math.max(1, answerable)),
    citationPrecision: round(citationHits / Math.max(1, answerable)),
    answerCoverage: round(coveragePasses / Math.max(1, answerable)),
    refusalAccuracy: round(refusalPasses / Math.max(1, refusals)),
    p50Ms: round(percentile(0.5)),
    p95Ms: round(percentile(0.95)),
    results,
  };
}

const ZERO_WEIGHTS: RankWeights = {
  lexical: 0,
  vector: 0,
  coverage: 0,
  phrase: 0,
  title: 0,
  evidence: 0,
};

export interface AblationProfile {
  id: string;
  label: string;
  note: string;
  weights: RankWeights;
  gate: HitGate;
  /** Which backend feeds the fused `vector` share. */
  vectorSignal: "dense" | "sparse";
  rerank: boolean;
}

/**
 * Every ranking system the README compares. Profiles run through the exact same
 * pipeline (chunking, relevance floor, fusion code) so the only thing that
 * changes is which signal is switched on — that is what makes the table a real
 * ablation and not three different products.
 *
 * `bm25` and the two single-signal rows are the baselines; the last row is the
 * shipped configuration.
 */
export const ABLATION_PROFILES: AblationProfile[] = [
  {
    id: "bm25",
    label: "BM25 only",
    note: "lexical baseline, no vectors",
    weights: { ...ZERO_WEIGHTS, lexical: 1 },
    gate: "lexical",
    vectorSignal: "dense",
    rerank: false,
  },
  {
    id: "dense",
    label: "Hashed dense only",
    note: "512-dim feature hashing, no lexical signal",
    weights: { ...ZERO_WEIGHTS, vector: 1 },
    gate: "any",
    vectorSignal: "dense",
    rerank: false,
  },
  {
    id: "tfidf",
    label: "TF-IDF sparse only",
    note: "idf fitted on the corpus, inverted-index scoring",
    weights: { ...ZERO_WEIGHTS, vector: 1 },
    gate: "any",
    vectorSignal: "sparse",
    rerank: false,
  },
  {
    id: "hybrid-hash",
    label: "Hybrid · hashed vector",
    note: "six signals fused, feature-hashed vector share",
    weights: DEFAULT_WEIGHTS,
    gate: "adaptive",
    vectorSignal: "dense",
    rerank: false,
  },
  {
    id: "hybrid",
    label: "Hybrid · TF-IDF (shipped)",
    note: "six signals fused, learned sparse vector share",
    weights: DEFAULT_WEIGHTS,
    gate: "adaptive",
    vectorSignal: "sparse",
    rerank: false,
  },
  {
    id: "hybrid-rerank",
    label: "Hybrid · TF-IDF + rerank",
    note: "cross-encoder proxy re-scores a 20-chunk pool",
    weights: DEFAULT_WEIGHTS,
    gate: "adaptive",
    vectorSignal: "sparse",
    rerank: true,
  },
];

/**
 * Second suite: the same 11 documents, asked the way a frustrated customer
 * actually types. Deliberately avoids the document vocabulary ("money back"
 * instead of "refund", "my people sign in" instead of "SSO"), which is where a
 * keyword index starts to slip. Every expected source is a real answer to the
 * question — nothing here is a trick.
 */
export const PARAPHRASE_CASES: Array<{ id: string; question: string; source: string }> = [
  { id: "p-money-back", question: "How do I get my money back if I paid for a whole year?", source: "refunds.md" },
  { id: "p-card-declined", question: "What happens when my card is declined?", source: "billing.md" },
  { id: "p-company-login", question: "Can my people sign in with our company account instead of passwords?", source: "sso.md" },
  { id: "p-backups", question: "How long do you keep backups of my workspace?", source: "data-residency.md" },
  { id: "p-europe", question: "Are my documents stored in Europe?", source: "data-residency.md" },
  { id: "p-api-calls", question: "How many API calls can my app make every minute?", source: "api-limits.md" },
  { id: "p-is-it-down", question: "Where can I see if the platform is down right now?", source: "sla.md" },
  { id: "p-wire", question: "Can I pay by wire transfer instead of a card?", source: "billing.md" },
  { id: "p-offline-credit", question: "If the service is offline for hours do I get compensated?", source: "sla.md" },
  { id: "p-training", question: "Is my content used to train your AI models?", source: "security.md" },
  { id: "p-teams", question: "Do you support Microsoft Teams?", source: "integrations.md" },
  { id: "p-webhook-timeout", question: "What happens if a webhook endpoint does not respond in time?", source: "integrations.md" },
  { id: "p-invite", question: "How many people can I invite to my workspace?", source: "plans.md" },
  { id: "p-move-region", question: "Can I move my workspace to another country?", source: "data-residency.md" },
  { id: "p-yearly-discount", question: "Is there a discount when I pay yearly?", source: "billing.md" },
  { id: "p-human-answer", question: "How fast will a human answer my ticket?", source: "support.md" },
];

export interface SuiteScore {
  cases: number;
  hitAtK: number;
  mrr: number;
  citationAt1: number;
  p50Ms: number;
}

export interface AblationRow {
  id: string;
  label: string;
  note: string;
  verbatim: SuiteScore;
  paraphrase: SuiteScore;
}

async function scoreSuite(
  rag: Rag,
  items: Array<{ question: string; source: string | null }>,
  k: number,
  weights: RankWeights,
  gate: HitGate,
  opts: RetrieveOptions = {},
): Promise<SuiteScore> {
  let hitCount = 0;
  let reciprocalRank = 0;
  let topOne = 0;
  const latencies: number[] = [];
  for (const item of items) {
    const started = performance.now();
    const hits = await rag.retrieve(item.question, k, weights, gate, opts);
    latencies.push(performance.now() - started);
    const rankIndex = hits.findIndex((hit) => hit.chunk.source === item.source);
    if (rankIndex >= 0) {
      hitCount += 1;
      reciprocalRank += 1 / (rankIndex + 1);
      if (rankIndex === 0) topOne += 1;
    }
  }
  const denom = Math.max(1, items.length);
  latencies.sort((a, b) => a - b);
  const median = latencies[Math.floor(latencies.length / 2)] ?? 0;
  return {
    cases: items.length,
    hitAtK: Number((hitCount / denom).toFixed(3)),
    mrr: Number((reciprocalRank / denom).toFixed(3)),
    citationAt1: Number((topOne / denom).toFixed(3)),
    p50Ms: Number(median.toFixed(2)),
  };
}

/**
 * Ablation: how much does each retrieval signal actually buy us?
 *
 * Two suites, same index. `verbatim` is the 20 answerable golden questions that
 * reuse document vocabulary; `paraphrase` is the 16 customer-voice questions
 * above. Abstention is not scored here — a single calibrated score floor is not
 * comparable across weight profiles, so refusal accuracy is only reported for
 * the shipped configuration.
 */
export async function runAblation(rag: Rag, k = 5): Promise<AblationRow[]> {
  const rows: AblationRow[] = [];
  const verbatim = EVAL_CASES.filter((item) => !item.negative && item.source);
  for (const profile of ABLATION_PROFILES) {
    rows.push({
      id: profile.id,
      label: profile.label,
      note: profile.note,
      verbatim: await scoreSuite(rag, verbatim, k, profile.weights, profile.gate, {
        vectorSignal: profile.vectorSignal,
        rerank: profile.rerank,
      }),
      paraphrase: await scoreSuite(rag, PARAPHRASE_CASES, k, profile.weights, profile.gate, {
        vectorSignal: profile.vectorSignal,
        rerank: profile.rerank,
      }),
    });
  }
  return rows;
}

export interface ChunkingRow {
  strategy: ChunkStrategy;
  chunks: number;
  verbatim: SuiteScore;
  paraphrase: SuiteScore;
}

/**
 * Chunking ablation: same documents, same ranking weights, only the way the
 * text is cut into passages changes. Rebuilds a fresh index per strategy so
 * nothing leaks between runs.
 */
export async function runChunkingAblation(knowledgeDir = "knowledge", k = 5): Promise<ChunkingRow[]> {
  const rows: ChunkingRow[] = [];
  const verbatim = EVAL_CASES.filter((item) => !item.negative && item.source);
  for (const strategy of ["fixed", "sentence", "heading"] as ChunkStrategy[]) {
    const rag = new Rag({
      embedder: new LocalHashEmbedder(),
      chunkSize: 900,
      chunkOverlap: 150,
      topK: 5,
      strategy,
      vectorSignal: "sparse",
      rerank: false,
    });
    const chunks = await seedDemoCorpus(rag, knowledgeDir);
    const opts: RetrieveOptions = { vectorSignal: "sparse", rerank: false };
    rows.push({
      strategy,
      chunks,
      verbatim: await scoreSuite(rag, verbatim, k, DEFAULT_WEIGHTS, "adaptive", opts),
      paraphrase: await scoreSuite(rag, PARAPHRASE_CASES, k, DEFAULT_WEIGHTS, "adaptive", opts),
    });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Conversational follow-ups                                          */
/* ------------------------------------------------------------------ */

export interface FollowUpCase {
  id: string;
  /** The user's first question — self-contained. */
  previous: string;
  /** The follow-up fragment that arrives on its own, with no noun of its own. */
  followUp: string;
  /** Expected source; `null` means the correct behaviour is to refuse. */
  source: string | null;
}

/**
 * 14 real follow-ups, written the way a customer actually continues a thread.
 * They are deliberately fragmentary ("And monthly?", "What about Team?"), which
 * is exactly the input a keyword index cannot handle on its own.
 */
export const FOLLOW_UP_CASES: FollowUpCase[] = [
  { id: "f-team-sla", previous: "What uptime SLA does Enterprise include?", followUp: "What about Team?", source: "sla.md" },
  { id: "f-monthly-refund", previous: "How long do annual subscribers have to request a refund?", followUp: "And monthly?", source: "refunds.md" },
  { id: "f-enterprise-support", previous: "How fast does Pro support respond?", followUp: "What about Enterprise?", source: "support.md" },
  { id: "f-move-region", previous: "Which data residency regions are available?", followUp: "Can I move my workspace between them?", source: "data-residency.md" },
  { id: "f-webhook-timeout", previous: "How many times are webhooks retried?", followUp: "What if the endpoint times out?", source: "integrations.md" },
  { id: "f-vat-annual", previous: "Can I download a VAT invoice?", followUp: "And for annual plans?", source: "billing.md" },
  { id: "f-status-incidents", previous: "Where can I check the current uptime status?", followUp: "Does it show incidents?", source: "sla.md" },
  { id: "f-transit", previous: "What encryption is used at rest?", followUp: "And in transit?", source: "security.md" },
  { id: "f-hours-utc", previous: "What hours is support available?", followUp: "Is that UTC+7?", source: "support.md" },
  { id: "f-singapore", previous: "Are my documents stored in Europe?", followUp: "What about Singapore?", source: "data-residency.md" },
  { id: "f-soc2-request", previous: "Can I get a SOC 2 report?", followUp: "How do I request it?", source: "security.md" },
  { id: "f-annual-refund", previous: "Can I get a refund on a monthly subscription?", followUp: "What about annual?", source: "refunds.md" },
  { id: "f-mobile-app", previous: "How long do annual subscribers have to request a refund?", followUp: "What about a mobile app?", source: null },
  { id: "f-crypto", previous: "How long do annual subscribers have to request a refund?", followUp: "Do you accept crypto?", source: null },
];

export interface FollowUpRow {
  id: string;
  previous: string;
  followUp: string;
  source: string | null;
  /** Rank of the expected source when the fragment is retrieved as-is. */
  naiveRank: number | null;
  /** Rank of the expected source after dialogue fusion. */
  fusedRank: number | null;
  naiveTopSource: string | null;
  fusedTopSource: string | null;
  naiveRefused: boolean;
  fusedRefused: boolean;
  rewritten: boolean;
  rewriteReason: string;
  standalone: string;
  latencyMs: number;
}

export interface FollowUpReport {
  cases: number;
  positives: number;
  negatives: number;
  naiveHitAt1: number;
  naiveHitAtK: number;
  fusedHitAt1: number;
  fusedHitAtK: number;
  rewrites: number;
  naiveNegativesRefused: number;
  fusedNegativesRefused: number;
  p50Ms: number;
  rows: FollowUpRow[];
}

/**
 * Measure what the dialogue layer buys us. For every case we retrieve twice:
 * once on the raw fragment ("naive", what the app did before v0.3) and once on
 * the fused standalone query. The delta is the point of `src/dialog.ts`.
 */
export async function runFollowUpSuite(rag: Rag, k = 5): Promise<FollowUpReport> {
  const rows: FollowUpRow[] = [];
  const vocabulary = rag.vocabulary();
  let naiveHit1 = 0;
  let naiveHitK = 0;
  let fusedHit1 = 0;
  let fusedHitK = 0;
  let positives = 0;
  let negatives = 0;
  let naiveNegativesRefused = 0;
  let fusedNegativesRefused = 0;
  let rewrites = 0;

  for (const item of FOLLOW_UP_CASES) {
    const resolved = resolveFollowUp(item.followUp, [{ question: item.previous, standalone: item.previous }], vocabulary);
    const started = performance.now();
    const naiveHits = await rag.retrieve(item.followUp, k);
    const fusedHits = await rag.retrieve(resolved.query, k);
    const latencyMs = performance.now() - started;
    if (resolved.rewritten) rewrites += 1;

    const rankOf = (hits: typeof naiveHits): number | null => {
      if (!item.source) return null;
      const index = hits.findIndex((hit) => hit.chunk.source === item.source);
      return index >= 0 ? index + 1 : null;
    };
    const naiveRank = rankOf(naiveHits);
    const fusedRank = rankOf(fusedHits);
    const naiveRefused = naiveHits.length === 0 || !passesEvidenceGate(naiveHits[0]);
    const fusedRefused =
      fusedHits.length === 0 ||
      !passesEvidenceGate(fusedHits[0]) ||
      (resolved.rewritten &&
        !followUpSupported(
          item.followUp,
          fusedHits.slice(0, 3).map((hit) => hit.chunk.text),
        ));

    if (item.source) {
      positives += 1;
      if (naiveRank === 1) naiveHit1 += 1;
      if (naiveRank !== null) naiveHitK += 1;
      if (fusedRank === 1) fusedHit1 += 1;
      if (fusedRank !== null) fusedHitK += 1;
    } else {
      negatives += 1;
      if (naiveRefused) naiveNegativesRefused += 1;
      if (fusedRefused) fusedNegativesRefused += 1;
    }

    rows.push({
      id: item.id,
      previous: item.previous,
      followUp: item.followUp,
      source: item.source,
      naiveRank,
      fusedRank,
      naiveTopSource: naiveHits[0]?.chunk.source ?? null,
      fusedTopSource: fusedHits[0]?.chunk.source ?? null,
      naiveRefused,
      fusedRefused,
      rewritten: resolved.rewritten,
      rewriteReason: resolved.reason,
      standalone: resolved.query,
      latencyMs,
    });
  }

  const latencies = rows.map((row) => row.latencyMs).sort((a, b) => a - b);
  const round = (value: number): number => Number(value.toFixed(3));
  return {
    cases: rows.length,
    positives,
    negatives,
    naiveHitAt1: round(naiveHit1 / Math.max(1, positives)),
    naiveHitAtK: round(naiveHitK / Math.max(1, positives)),
    fusedHitAt1: round(fusedHit1 / Math.max(1, positives)),
    fusedHitAtK: round(fusedHitK / Math.max(1, positives)),
    rewrites,
    naiveNegativesRefused,
    fusedNegativesRefused,
    p50Ms: round(latencies[Math.floor(latencies.length / 2)] ?? 0),
    rows,
  };
}
