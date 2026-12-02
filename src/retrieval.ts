import { foldPlural, tokenize } from "./text.ts";
import type { Chunk, SearchHit } from "./types.ts";

/**
 * Broad related-term table: used for *recall* only (BM25 + sparse TF-IDF query
 * expansion). It is allowed to be loose — "phone" pulling in "support" is a
 * perfectly good way to find the support page.
 */
const EXPANSIONS: Record<string, string[]> = {
  cost: ["price", "pricing", "fee"],
  pricing: ["cost", "plan", "fee"],
  price: ["cost", "pricing", "fee"],
  money: ["refund", "refunded", "billing", "invoice", "paid"],
  back: ["refund", "refunded"],
  paid: ["billing", "invoice", "refund"],
  yearly: ["annual", "year"],
  annual: ["yearly", "year"],
  invite: ["seat", "seats", "member", "members"],
  member: ["seat", "seats", "invite"],
  seats: ["seat", "member", "people"],
  password: ["sso", "saml", "sign", "login"],
  sign: ["sso", "saml", "login", "password"],
  login: ["sso", "saml", "sign", "password"],
  down: ["status", "outage", "availability"],
  offline: ["status", "outage", "availability", "uptime"],
  phone: ["call", "support"],
  ticket: ["support", "help", "ticket"],
  human: ["support", "response", "ticket"],
  country: ["region", "residency"],
  europe: ["eu", "region", "residency"],
  document: ["data", "content", "document"],
  documents: ["data", "content", "document"],
  refund: ["refunded", "money", "back"],
  cancel: ["cancellation", "terminate"],
  support: ["help", "response", "ticket"],
  secure: ["security", "encrypted", "encryption"],
  encrypt: ["security", "encrypted", "encryption"],
  data: ["storage", "residency", "region"],
  sso: ["saml", "single", "sign"],
  limit: ["rate", "quota", "throttle"],
  uptime: ["sla", "availability", "status"],
  onboard: ["onboarding", "setup", "implementation"],
  invoice: ["billing", "vat", "receipt"],
  webhook: ["integration", "retry", "delivery"],
};

/**
 * Strict paraphrase table: used for *coverage* and the evidence/abstention
 * signal, where every entry must be a real substitute for the query term.
 * "invite" → "seat" belongs here; "phone" → "support" does not, because a chunk
 * about support tickets does not answer a question about phone support.
 */
const EQUIVALENTS: Record<string, string[]> = {
  cost: ["price", "pricing"],
  pricing: ["cost", "price"],
  price: ["cost", "pricing"],
  money: ["refund"],
  back: ["refund"],
  yearly: ["annual", "year"],
  annual: ["yearly", "year"],
  invite: ["seat", "member"],
  member: ["seat"],
  seats: ["seat", "member"],
  password: ["sso", "saml"],
  login: ["sso", "saml"],
  sign: ["sso", "saml"],
  down: ["status", "outage"],
  offline: ["outage", "availability"],
  human: ["support"],
  country: ["region", "residency"],
  europe: ["eu", "region"],
  refund: ["refunded"],
  cancel: ["cancellation"],
  secure: ["security", "encryption"],
  encrypt: ["encryption"],
  limit: ["rate", "quota"],
  uptime: ["sla", "availability"],
  onboard: ["onboarding"],
};

export interface QuerySignals {
  tokens: string[];
  unique: string[];
  expanded: string[];
}

export function querySignals(query: string): QuerySignals {
  const tokens = tokenize(query);
  const unique = Array.from(new Set(tokens));
  const expanded = Array.from(
    new Set(unique.flatMap((token) => [token, ...(EXPANSIONS[token] ?? [])])),
  );
  return { tokens, unique, expanded };
}

/**
 * Group query terms that share a synonym so a paraphrase is not punished for
 * avoiding document wording. "invite" and "member" collapse into one concept:
 * a chunk that says "20 seats" covers it once — not zero times (the wording
 * differs) and not twice (that would inflate coverage).
 */
export function conceptGroups(terms: string[]): string[][] {
  const parent = new Map<string, string>();
  for (const term of terms) parent.set(term, term);
  const find = (term: string): string => {
    let root = term;
    while ((parent.get(root) ?? root) !== root) root = parent.get(root)!;
    parent.set(term, root);
    return root;
  };
  const union = (a: string, b: string): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootA, rootB);
  };
  const owner = new Map<string, string>();
  for (const term of terms) {
    for (const raw of EQUIVALENTS[term] ?? []) {
      const member = foldPlural(raw.toLowerCase());
      const holder = owner.get(member);
      if (holder) union(holder, term);
      else owner.set(member, term);
    }
  }
  const groups = new Map<string, string[]>();
  for (const term of terms) {
    const root = find(term);
    const list = groups.get(root) ?? [];
    list.push(term);
    groups.set(root, list);
  }
  return Array.from(groups.values());
}

interface Bm25Result {
  scores: number[];
  queryCount: number;
}

/** BM25 over the whole corpus. Kept dependency-free so the demo stays portable. */
function bm25(chunks: Chunk[], signals: QuerySignals): Bm25Result {
  const tokenized = chunks.map((chunk) => tokenize(chunk.text));
  const avgLength =
    tokenized.reduce((sum, tokens) => sum + tokens.length, 0) / Math.max(1, tokenized.length);
  const docFreq = new Map<string, number>();
  for (const tokens of tokenized) {
    const seen = new Set(tokens);
    for (const term of signals.expanded) if (seen.has(term)) docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
  }
  const N = Math.max(1, tokenized.length);
  const k1 = 1.35;
  const b = 0.72;
  const scores = tokenized.map((tokens) => {
    const freq = new Map<string, number>();
    for (const token of tokens) freq.set(token, (freq.get(token) ?? 0) + 1);
    let score = 0;
    for (const term of signals.expanded) {
      const tf = freq.get(term) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const norm = tf + k1 * (1 - b + b * (tokens.length / Math.max(1, avgLength)));
      score += idf * ((tf * (k1 + 1)) / norm);
    }
    return score;
  });
  return { scores, queryCount: signals.expanded.length };
}

function normalize(values: number[]): number[] {
  const max = Math.max(0, ...values);
  if (max <= 0) return values.map(() => 0);
  return values.map((value) => Math.max(0, value) / max);
}

function phraseBoost(text: string, signals: QuerySignals): number {
  if (signals.tokens.length < 2) return 0;
  const flat = " " + text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  let hits = 0;
  for (let i = 0; i < signals.tokens.length - 1; i++) {
    const phrase = " " + signals.tokens[i] + " " + signals.tokens[i + 1] + " ";
    if (flat.includes(phrase)) hits += 1;
  }
  return Math.min(1, hits / Math.max(1, signals.tokens.length - 1));
}

function coverage(text: string, unique: string[]): number {
  if (unique.length === 0) return 0;
  const tokens = new Set(tokenize(text));
  const hits = unique.filter((token) => tokens.has(token)).length;
  return hits / unique.length;
}

/** Filename + heading trail, e.g. "refunds" or "acme cloud plans > team". */
function titleText(chunk: Chunk): string {
  const file = chunk.source.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ");
  const nl = chunk.text.indexOf("\n");
  const trail = nl > 0 ? chunk.text.slice(0, nl) : "";
  return file + " " + trail;
}

/** Fraction of distinctive query terms found in the document title / heading trail. */
function titleBoost(chunk: Chunk, unique: string[]): number {
  if (unique.length === 0) return 0;
  const tokens = new Set(tokenize(titleText(chunk)).map((t) => (t.length > 3 ? t.replace(/s$/, "") : t)));
  let hits = 0;
  for (const term of unique) {
    if (term.length < 4) continue;
    if (tokens.has(term.replace(/s$/, ""))) hits += 1;
  }
  return Math.min(1, hits / 2);
}

export interface RankWeights {
  vector: number;
  lexical: number;
  coverage: number;
  phrase: number;
  title: number;
  evidence: number;
}

export const DEFAULT_WEIGHTS: RankWeights = {
  lexical: 0.30,
  vector: 0.18,
  evidence: 0.18,
  title: 0.16,
  coverage: 0.10,
  phrase: 0.08,
};

/**
 * Relevance floor applied after fusion.
 * - `lexical`: a hit must share at least one literal query term or the heading.
 * - `adaptive`: the same, unless the dense score is decisively high — this is what
 *   lets a paraphrased question ("my money back") still reach the refund policy
 *   without lowering the bar for unrelated questions.
 * - `any`: dense-only ablation mode; nothing but the score floor applies.
 */
export type HitGate = "lexical" | "adaptive" | "any";

export const ADAPTIVE_VECTOR_FLOOR = 0.55;

export interface RankOptions {
  /**
   * Pre-computed semantic scores aligned with `chunks`. Lets the caller swap the
   * signal source (hashed bag-of-words, learned TF-IDF, hosted embeddings)
   * without touching the fusion code — which is what makes the ablation honest:
   * one fusion implementation, one set of weights, different signal backends.
   */
  vectorScores?: number[];
}

/**
 * Hybrid retrieval: BM25 + dense cosine + IDF-weighted evidence + heading match
 * + query coverage + adjacent-phrase boost.
 *
 * The weights are deliberately tuned for a *grounded support copilot*: exact
 * policy terms (prices, SLA numbers, limits) and the document heading must
 * dominate, because a confident citation of the wrong policy page is worse than
 * saying "I don't know". The dense side is down-weighted on purpose: the demo
 * ships a dependency-free hash embedder, so cosine is a weak semantic prior.
 * With a hosted embedding model, raise `vector` — see README.
 *
 * Weights are tuned on the 24-case dev set in `src/evaluation.ts`.
 */
export function hybridRank(
  chunks: Chunk[],
  queryVector: number[],
  query: string,
  k: number,
  weights: RankWeights = DEFAULT_WEIGHTS,
  gate: HitGate = "adaptive",
  opts: RankOptions = {},
): SearchHit[] {
  if (chunks.length === 0) return [];
  const signals = querySignals(query);
  const lexical = bm25(chunks, signals);
  const vectorScores =
    opts.vectorScores ??
    chunks.map((chunk) => {
      let dot = 0;
      const n = Math.min(queryVector.length, chunk.vector.length);
      for (let i = 0; i < n; i++) dot += queryVector[i] * chunk.vector[i];
      return dot;
    });
  const vecNorm = normalize(vectorScores);
  const lexNorm = normalize(lexical.scores);

  // IDF-weighted evidence: rare question terms count more than boilerplate ones,
  // which is what lets the app abstain instead of citing an unrelated policy.
  const N = chunks.length;
  const sets = chunks.map((chunk) => new Set(tokenize(chunk.text)));
  const idf = (term: string): number => {
    let df = 0;
    for (const set of sets) if (set.has(term)) df += 1;
    return Math.log(1 + (N + 1) / (df + 1));
  };
  const groups = conceptGroups(signals.unique).map((terms) => {
    const members = new Set<string>();
    for (const term of terms) {
      members.add(term);
      for (const raw of EQUIVALENTS[term] ?? []) members.add(foldPlural(raw.toLowerCase()));
    }
    return { terms, members, idf: terms.reduce((sum, term) => sum + idf(term), 0) };
  });
  const totalIdf = groups.reduce((sum, group) => sum + group.idf, 0) || 1;

  const ranked: SearchHit[] = chunks.map((chunk, index) => {
    const cov = coverage(chunk.text, signals.expanded);
    const phrase = phraseBoost(chunk.text, signals);
    const title = titleBoost(chunk, signals.expanded);
    const present = new Set(tokenize(chunk.text));
    let coveredIdf = 0;
    for (const group of groups) {
      for (const member of group.members) {
        if (present.has(member)) {
          coveredIdf += group.idf;
          break;
        }
      }
    }
    const evidence = coveredIdf / totalIdf;
    const score =
      weights.vector * vecNorm[index] +
      weights.lexical * lexNorm[index] +
      weights.coverage * cov +
      weights.phrase * phrase +
      weights.title * title +
      weights.evidence * evidence;
    return {
      chunk,
      score,
      vectorScore: vecNorm[index],
      lexicalScore: lexNorm[index],
      coverage: cov,
      phraseBoost: phrase,
      titleBoost: title,
      evidence,
    };
  });

  ranked.sort((a, b) => b.score - a.score || b.coverage - a.coverage);
  return ranked
    .slice(0, Math.max(1, k))
    .filter((hit) => {
      if (hit.score <= 0.04) return false;
      const lexicalSignal = hit.coverage > 0 || hit.lexicalScore > 0;
      if (gate === "any") return lexicalSignal || hit.vectorScore > 0.2;
      if (gate === "lexical") return lexicalSignal;
      return lexicalSignal || hit.vectorScore >= ADAPTIVE_VECTOR_FLOOR;
    });
}
