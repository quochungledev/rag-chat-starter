import { planChunks, type ChunkStrategy } from "./chunking.ts";
import { scanDocument } from "./guard.ts";
import { rerankHits } from "./rerank.ts";
import { stableId, tokenize } from "./text.ts";
import { TfidfIndex } from "./tfidf.ts";
import { DEFAULT_WEIGHTS, hybridRank, querySignals, type HitGate, type RankWeights } from "./retrieval.ts";
import { VectorStore } from "./store.ts";
import type {
  ChatMessage,
  Chunk,
  Citation,
  Embedder,
  RetrievedContext,
  SearchHit,
} from "./types.ts";

function trimSnippet(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : flat.slice(0, max - 1).trimEnd() + "\u2026";
}

export const SYSTEM_PROMPT =
  "You are a precise assistant that answers strictly from the provided CONTEXT.\n" +
  "- Cite sources inline using [n] matching the context block numbers.\n" +
  "- If the answer is not contained in the context, say you do not know.\n" +
  "- Be concise and never invent facts.";

/**
 * The abstention rule, shared by the HTTP path and the eval harness so the
 * product cannot claim a refusal rate it does not implement.
 *
 * Use the *first-stage* score: reranking multiplies final scores by its blend
 * weight, which would make every answer look weak. `evidence` is the
 * IDF-weighted share of the question's concept groups the chunk covers; a chunk
 * that contains "support" but not the asked-about thing scores low on purpose.
 */
export function passesEvidenceGate(hit: {
  score: number;
  evidence: number;
  firstStageScore?: number;
}): boolean {
  const calibrated = hit.firstStageScore ?? hit.score;
  return calibrated >= 0.5 && hit.evidence >= 0.25;
}

export interface RagOptions {
  embedder: Embedder;
  chunkSize: number;
  chunkOverlap: number;
  topK: number;
  store?: VectorStore;
  /** Chunking strategy; `heading` is the shipped default. */
  strategy?: ChunkStrategy;
  /** Which signal feeds the fused `vector` share: hashed dense or learned TF-IDF. */
  vectorSignal?: "dense" | "sparse";
  /** Apply the cross-encoder-proxy reranker to a wider candidate pool. */
  rerank?: boolean;
  /** Weight of the first-stage score in the rerank blend (0..1). */
  rerankWeight?: number;
}

export interface RetrieveOptions {
  rerank?: boolean;
  /** Override the first-stage blend weight for this call (sweeps, tests). */
  rerankWeight?: number;
  /** Ablation switch: retrieve poisoned chunks anyway, to show the attack landing. */
  allowPoisoned?: boolean;
  /** Override the signal backend for this call (used by the pipeline ablation). */
  vectorSignal?: "dense" | "sparse";
}

export class Rag {
  readonly embedder: Embedder;
  readonly chunkSize: number;
  readonly chunkOverlap: number;
  readonly topK: number;
  readonly store: VectorStore;
  readonly strategy: ChunkStrategy;
  readonly vectorSignal: "dense" | "sparse";
  readonly rerank: boolean;
  readonly rerankWeight: number;
  private seq = 0;
  private sparse: TfidfIndex | null = null;
  private sparseFittedFor = -1;
  private vocab: Set<string> | null = null;
  private vocabFittedFor = -1;

  constructor(opts: RagOptions) {
    this.embedder = opts.embedder;
    this.chunkSize = opts.chunkSize;
    this.chunkOverlap = opts.chunkOverlap;
    this.topK = opts.topK;
    this.store = opts.store ?? new VectorStore();
    this.strategy = opts.strategy ?? "heading";
    this.vectorSignal = opts.vectorSignal ?? "dense";
    this.rerank = opts.rerank ?? false;
    this.rerankWeight = opts.rerankWeight ?? 0.3;
  }

  /** Chunk + embed a document and add it to the index. Returns the number of chunks added. */
  async ingest(source: string, text: string): Promise<number> {
    // Injection scan happens before embedding: a hostile upload is indexed (so
    // operators can see it in Sources) but flagged, and retrieval skips it.
    const scan = scanDocument(text);
    const parts = planChunks(text, {
      size: this.chunkSize,
      overlap: this.chunkOverlap,
      strategy: this.strategy,
    });
    if (parts.length === 0) return 0;
    const vectors = await this.embedder.embed(parts);
    this.seq += 1;
    const docId = stableId(source + "|" + parts.length + "|" + this.seq);
    const chunks: Chunk[] = parts.map((piece, i) => ({
      id: docId + ":" + i,
      docId,
      source,
      index: i,
      text: piece,
      vector: vectors[i],
      poisoned: scan.poisoned,
    }));
    this.store.add(chunks);
    return chunks.length;
  }

  /** TF-IDF index refit lazily whenever the corpus changes shape. */
  private sparseIndex(enabled: boolean): TfidfIndex | null {
    if (!enabled) return null;
    if (!this.sparse || this.sparseFittedFor !== this.store.size) {
      const index = new TfidfIndex();
      index.fit(this.store.chunks.map((chunk) => chunk.text));
      this.sparse = index;
      this.sparseFittedFor = this.store.size;
    }
    return this.sparse;
  }

  /** Force a refit, e.g. after loading a persisted index from disk. */
  refresh(): void {
    this.sparse = null;
    this.sparseFittedFor = -1;
    this.vocab = null;
    this.vocabFittedFor = -1;
  }

  /**
   * Every content token the index has ever seen. The dialogue layer uses it to
   * tell "what about Singapore?" (known entity, safe to fuse) from "what about a
   * mobile app?" (nothing in the corpus, so do not inherit the previous answer).
   */
  vocabulary(): ReadonlySet<string> {
    if (!this.vocab || this.vocabFittedFor !== this.store.size) {
      const set = new Set<string>();
      for (const chunk of this.store.chunks) {
        for (const term of tokenize(chunk.text)) set.add(term);
      }
      this.vocab = set;
      this.vocabFittedFor = this.store.size;
    }
    return this.vocab;
  }

  async retrieve(
    query: string,
    k = this.topK,
    weights: RankWeights = DEFAULT_WEIGHTS,
    gate: HitGate = "adaptive",
    opts: RetrieveOptions = {},
  ): Promise<SearchHit[]> {
    // The sparse signal sees the same synonym expansion BM25 does; without it
    // "how many people can I invite" never touches a chunk that only says
    // "seats", and the vector share of the fusion stays at zero.
    const expandedQuery = querySignals(query).expanded.join(" ");
    const [vec] = await this.embedder.embed([query]);
    const signal = opts.vectorSignal ?? this.vectorSignal;
    const sparse = this.sparseIndex(signal === "sparse");
    const allScores = sparse ? sparse.scoreAll(expandedQuery) : null;

    const chunks: Chunk[] = [];
    const vectorScores: number[] = [];
    for (let i = 0; i < this.store.chunks.length; i += 1) {
      const chunk = this.store.chunks[i];
      if (!opts.allowPoisoned && chunk.poisoned) continue;
      chunks.push(chunk);
      if (allScores) vectorScores.push(allScores[i]);
    }
    if (chunks.length === 0) return [];

    const shouldRerank = opts.rerank ?? this.rerank;
    const take = shouldRerank ? Math.max(k * 4, 20) : k;
    const hits = hybridRank(chunks, vec, query, take, weights, gate, {
      vectorScores: allScores ? vectorScores : undefined,
    });
    return shouldRerank ? rerankHits(hits, query, k, opts.rerankWeight ?? this.rerankWeight) : hits;
  }

  async composeContext(query: string): Promise<RetrievedContext> {
    // Retrieval returns a ranked list; the evidence gate decides whether any of
    // it is strong enough to answer with. Below the gate the copilot refuses;
    // above it, the weaker tail chunks still ship so the operator can audit the
    // neighbourhood the answer was chosen from.
    const ranked = await this.retrieve(query);
    const hits = ranked.length > 0 && passesEvidenceGate(ranked[0]) ? ranked : [];
    const citations: Citation[] = hits.map((h, i) => ({
      ref: i + 1,
      source: h.chunk.source,
      score: Number(h.score.toFixed(4)),
      snippet: trimSnippet(h.chunk.text, 240),
      vectorScore: Number(h.vectorScore.toFixed(4)),
      lexicalScore: Number(h.lexicalScore.toFixed(4)),
      coverage: Number(h.coverage.toFixed(4)),
      evidence: Number(h.evidence.toFixed(4)),
    }));
    const blocks = hits.map(
      (h, i) =>
        "[" +
        (i + 1) +
        "] source: " +
        h.chunk.source +
        " (hybrid " +
        h.score.toFixed(3) +
        ", vector " +
        h.vectorScore.toFixed(3) +
        ", bm25 " +
        h.lexicalScore.toFixed(3) +
        ")\n" +
        h.chunk.text,
    );
    const prompt = blocks.length > 0 ? blocks.join("\n\n---\n\n") : "(no relevant context found)";
    return { prompt, citations, hits };
  }

  buildMessages(question: string, ctx: RetrievedContext): ChatMessage[] {
    return [
      { role: "system", content: SYSTEM_PROMPT + "\n\nCONTEXT:\n" + ctx.prompt },
      { role: "user", content: question },
    ];
  }

  stats(): {
    docs: number;
    chunks: number;
    embedder: string;
    strategy: string;
    vectorSignal: string;
    rerank: boolean;
    poisoned: number;
  } {
    const docs = new Set(this.store.chunks.map((c) => c.docId));
    return {
      docs: docs.size,
      chunks: this.store.size,
      embedder: this.embedder.kind,
      strategy: this.strategy,
      vectorSignal: this.vectorSignal,
      rerank: this.rerank,
      poisoned: this.store.chunks.filter((chunk) => chunk.poisoned).length,
    };
  }

  sources(): Array<{ source: string; chunks: number }> {
    const map = new Map<string, number>();
    for (const c of this.store.chunks) map.set(c.source, (map.get(c.source) ?? 0) + 1);
    return Array.from(map.entries()).map(([source, chunks]) => ({ source, chunks }));
  }

  retrievalMode(): string {
    const signal = this.vectorSignal === "sparse" ? "tf-idf sparse" : "hashed dense";
    const tail = this.rerank ? " · rerank on" : "";
    return "hybrid: bm25 30% · " + signal + " 18% · evidence 18% · heading 16% · coverage 10% · phrase 8%" + tail;
  }
}
