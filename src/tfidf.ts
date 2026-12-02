import { tokenize } from "./text.ts";

/**
 * Learned sparse TF-IDF index over a chunk corpus.
 *
 * This is the "real IR" counterpart to the hashed bag-of-words embedder: the
 * vocabulary and IDF weights are fitted from the corpus instead of being hashed
 * into a fixed-width vector, so rare policy terms ("saml", "aes-256", "soc 2")
 * get the weight they deserve instead of colliding with unrelated tokens.
 *
 * Scoring is an inverted-index dot product, so query cost scales with the number
 * of *matching* postings rather than with corpus size.
 */
export interface TfidfHit {
  index: number;
  score: number;
}

export interface TfidfOptions {
  /** Drop terms that appear in fewer than this many chunks. */
  minDf?: number;
  /** Cap vocabulary size by keeping the highest-IDF terms (0 = no cap). */
  maxTerms?: number;
}

export class TfidfIndex {
  private readonly idf = new Map<string, number>();
  private readonly postings = new Map<string, Array<[number, number]>>();
  private readonly norms: number[] = [];
  private readonly minDf: number;
  private readonly maxTerms: number;
  private docCount = 0;

  constructor(opts: TfidfOptions = {}) {
    this.minDf = Math.max(1, opts.minDf ?? 1);
    this.maxTerms = Math.max(0, opts.maxTerms ?? 0);
  }

  get fitted(): boolean {
    return this.docCount > 0;
  }

  get vocabSize(): number {
    return this.idf.size;
  }

  get size(): number {
    return this.docCount;
  }

  /** Fit vocabulary + IDF, then index every document. Deterministic. */
  fit(texts: string[]): void {
    this.idf.clear();
    this.postings.clear();
    this.norms.length = 0;
    this.docCount = texts.length;
    if (texts.length === 0) return;

    const tokenized = texts.map((text) => tokenize(text));
    const df = new Map<string, number>();
    for (const tokens of tokenized) {
      for (const term of new Set(tokens)) df.set(term, (df.get(term) ?? 0) + 1);
    }

    let terms = Array.from(df.entries()).filter(([, count]) => count >= this.minDf);
    if (this.maxTerms > 0 && terms.length > this.maxTerms) {
      terms = terms.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, this.maxTerms);
    }
    const N = texts.length;
    for (const [term, count] of terms) {
      this.idf.set(term, Math.log((N + 1) / (count + 0.5)) + 1);
    }

    for (let doc = 0; doc < tokenized.length; doc += 1) {
      const tf = new Map<string, number>();
      for (const term of tokenized[doc]) {
        if (this.idf.has(term)) tf.set(term, (tf.get(term) ?? 0) + 1);
      }
      let norm = 0;
      for (const [term, count] of tf) {
        // Sublinear tf: a chunk that repeats "refund" 9 times is not 9x about refunds.
        const weight = (1 + Math.log(count)) * (this.idf.get(term) ?? 0);
        const list = this.postings.get(term);
        if (list) list.push([doc, weight]);
        else this.postings.set(term, [[doc, weight]]);
        norm += weight * weight;
      }
      this.norms[doc] = Math.sqrt(norm) || 1;
    }
  }

  /** Query-side weights: idf-scaled tf, L2-normalised. */
  private queryVector(query: string): Array<[string, number]> {
    const tf = new Map<string, number>();
    for (const term of tokenize(query)) {
      if (this.idf.has(term)) tf.set(term, (tf.get(term) ?? 0) + 1);
    }
    let norm = 0;
    const weights: Array<[string, number]> = [];
    for (const [term, count] of tf) {
      const weight = (1 + Math.log(count)) * (this.idf.get(term) ?? 0);
      weights.push([term, weight]);
      norm += weight * weight;
    }
    const scale = Math.sqrt(norm) || 1;
    return weights.map(([term, weight]) => [term, weight / scale] as [string, number]);
  }

  /**
   * Cosine similarity from the inverted index. Returns one score per document,
   * in `[0, 1]`, aligned with the order used in `fit`.
   */
  scoreAll(query: string): number[] {
    const scores = new Array<number>(this.docCount).fill(0);
    if (!this.fitted) return scores;
    for (const [term, qWeight] of this.queryVector(query)) {
      const list = this.postings.get(term);
      if (!list) continue;
      for (const [doc, dWeight] of list) scores[doc] += qWeight * dWeight;
    }
    for (let doc = 0; doc < scores.length; doc += 1) {
      scores[doc] = scores[doc] / this.norms[doc];
    }
    return scores;
  }

  /** Top-k documents by cosine, used by the sparse-only ablation baseline. */
  search(query: string, k: number): TfidfHit[] {
    const scores = this.scoreAll(query);
    const hits: TfidfHit[] = [];
    for (let i = 0; i < scores.length; i += 1) {
      if (scores[i] > 0) hits.push({ index: i, score: scores[i] });
    }
    hits.sort((a, b) => b.score - a.score || a.index - b.index);
    return hits.slice(0, Math.max(1, k));
  }

  /** Terms with the strongest idf weight in a query — handy for debug output. */
  topTerms(query: string, limit = 5): Array<{ term: string; weight: number }> {
    return this.queryVector(query)
      .map(([term, weight]) => ({ term, weight: Number(weight.toFixed(4)) }))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, limit);
  }
}
