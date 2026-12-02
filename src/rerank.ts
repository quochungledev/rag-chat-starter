import { foldPlural, tokenize } from "./text.ts";
import type { SearchHit } from "./types.ts";

/**
 * Two-stage retrieval, stage two: a lexical cross-encoder proxy.
 *
 * A real cross-encoder scores (query, passage) jointly. Shipping one would mean
 * a model download, so this approximates the same idea with signals that only
 * make sense *given both texts at once* — term proximity, adjacent bigrams,
 * exact identifiers (numbers, prices, SLAs) and heading agreement. That is what
 * separates a passage that merely shares keywords from one that actually
 * answers the question.
 */
export interface RerankSignals {
  proximity: number;
  bigram: number;
  identifiers: number;
  heading: number;
}

export interface RerankResult {
  score: number;
  signals: RerankSignals;
}

const ID_PATTERN = /\$?\d+(?:[.,]\d+)?\s*(?:%|days?|minutes?|hours?|seats?|tb|gb|ms)?|tls\s*\d(?:\.\d)?|aes-?\d+|soc\s*2|v\d+/gi;

function identifiers(text: string): string[] {
  return (text.match(ID_PATTERN) ?? [])
    .map((token) =>
      token
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/(\d),(?=\d{3}\b)/g, "$1")
        .trim(),
    )
    .filter((token) => token.length > 1);
}

/** Fraction of order-preserving query bigrams that appear verbatim. */
function bigramOverlap(tokens: string[], words: string[]): number {
  if (tokens.length < 2) return 0;
  const flat = " " + words.join(" ") + " ";
  let hits = 0;
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if (flat.includes(" " + tokens[i] + " " + tokens[i + 1] + " ")) hits += 1;
  }
  return hits / (tokens.length - 1);
}

/**
 * Fraction of distinct query terms that sit inside the tightest window found in
 * the passage. A chunk that says "seats ... plan" 400 characters apart is not as
 * good as one that says "Team includes 20 seats".
 */
function proximity(tokens: string[], words: string[]): number {
  const wanted = Array.from(new Set(tokens));
  if (wanted.length < 2) return 0;
  const wantedSet = new Set(wanted);
  const positions = new Map<string, number[]>();
  for (let i = 0; i < words.length; i += 1) {
    if (!wantedSet.has(words[i])) continue;
    const list = positions.get(words[i]);
    if (list) list.push(i);
    else positions.set(words[i], [i]);
  }
  if (positions.size < 2) return 0;
  // Coverage matters as much as tightness: a chunk that only mentions half the
  // query should not outrank one that mentions all of it.
  const coverage = positions.size / wanted.length;
  const spanScore = (span: number) => 1 / (1 + span / 8);

  let bestSpan = Infinity;
  const termList = Array.from(positions.keys());
  const cursor = new Map<string, number>(termList.map((term) => [term, 0]));
  for (;;) {
    let low = Infinity;
    let high = -Infinity;
    let lowTerm = "";
    for (const term of termList) {
      const list = positions.get(term)!;
      const value = list[cursor.get(term)!];
      if (value === undefined) return coverage * spanScore(bestSpan);
      if (value < low) {
        low = value;
        lowTerm = term;
      }
      if (value > high) high = value;
    }
    bestSpan = Math.min(bestSpan, high - low);
    const next = cursor.get(lowTerm)! + 1;
    if (next >= positions.get(lowTerm)!.length) return coverage * spanScore(bestSpan);
    cursor.set(lowTerm, next);
  }
}

function headingAgreement(tokens: string[], text: string): number {
  const newline = text.indexOf("\n");
  const heading = newline > 0 ? text.slice(0, newline) : "";
  if (heading.length === 0) return 0;
  const headingTokens = new Set(tokenize(heading));
  if (headingTokens.size === 0) return 0;
  let hits = 0;
  for (const term of new Set(tokens)) if (headingTokens.has(term)) hits += 1;
  return Math.min(1, hits / 2);
}

export function rerankScore(query: string, text: string): RerankResult {
  const tokens = tokenize(query);
  // Fold plurals in the passage the same way the query is tokenised, otherwise
  // "seat" from the question never matches "seats" in the text.
  const words = text
    .toLowerCase()
    .split(/[^a-z0-9$%.]+/i)
    .filter(Boolean)
    .map(foldPlural);
  const queryIds = identifiers(query);
  const textIds = new Set(identifiers(text));
  const idHits = queryIds.filter((token) => textIds.has(token)).length;
  const signals: RerankSignals = {
    proximity: Number(proximity(tokens, words).toFixed(3)),
    bigram: Number(bigramOverlap(tokens, words).toFixed(3)),
    identifiers: queryIds.length === 0 ? 0 : Number((idHits / queryIds.length).toFixed(3)),
    heading: Number(headingAgreement(tokens, text).toFixed(3)),
  };
  const score =
    0.38 * signals.proximity + 0.24 * signals.bigram + 0.26 * signals.identifiers + 0.12 * signals.heading;
  return { score: Number(Math.min(1, Math.max(0, score)).toFixed(4)), signals };
}

/**
 * Re-score a candidate pool and keep the best `k`.
 *
 * The first-stage score still counts for half the final ranking (it encodes
 * corpus-wide evidence), but a passage that wins the cross-encoder signals gets
 * pushed above a passage that only matched keyword-wise.
 */
export function rerankHits(hits: SearchHit[], query: string, k: number, firstStageWeight = 0.3): SearchHit[] {
  const scored = hits.map((hit) => {
    const { score, signals } = rerankScore(query, hit.chunk.text);
    const blended = Number((firstStageWeight * hit.score + (1 - firstStageWeight) * score).toFixed(4));
    return {
      hit: {
        ...hit,
        score: blended,
        firstStageScore: hit.score,
        rerankScore: score,
        rerankSignals: signals,
      } as SearchHit,
    };
  });
  scored.sort((a, b) => b.hit.score - a.hit.score);
  return scored.slice(0, Math.max(1, k)).map((row) => row.hit);
}
