import type { Chunk } from "./types.ts";

export type VectorHit = { chunk: Chunk; score: number };

export function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** In-memory vector index with brute-force cosine search (fine up to ~100k chunks). */
export class VectorStore {
  chunks: Chunk[] = [];

  get size(): number {
    return this.chunks.length;
  }

  add(chunks: Chunk[]): void {
    for (const c of chunks) this.chunks.push(c);
  }

  clear(): void {
    this.chunks = [];
  }

  /** Drop every chunk that came from one source document. Returns chunks removed. */
  removeSource(source: string): number {
    const before = this.chunks.length;
    this.chunks = this.chunks.filter((chunk) => chunk.source !== source);
    return before - this.chunks.length;
  }

  search(query: number[], k: number): VectorHit[] {
    const scored: VectorHit[] = this.chunks.map((chunk) => ({
      chunk,
      score: cosine(query, chunk.vector),
    }));
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, Math.max(1, k)).filter((h) => h.score > 0);
  }

  toJSON(): unknown {
    return { version: 1, chunks: this.chunks };
  }

  static fromJSON(raw: unknown): VectorStore {
    const store = new VectorStore();
    const data = raw as { chunks?: Chunk[] } | null;
    if (data && Array.isArray(data.chunks)) store.chunks = data.chunks;
    return store;
  }
}
