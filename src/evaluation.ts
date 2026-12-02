import type { Rag } from "./rag.ts";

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
 */
function isRefusal(hit: { score: number; evidence: number }): boolean {
  return hit.score < 0.5 || hit.evidence < 0.25;
}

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
      const passed = !top || isRefusal(top);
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
