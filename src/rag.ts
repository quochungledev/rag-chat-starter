import { chunkText, stableId } from "./text.ts";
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

export interface RagOptions {
  embedder: Embedder;
  chunkSize: number;
  chunkOverlap: number;
  topK: number;
  store?: VectorStore;
}

export class Rag {
  readonly embedder: Embedder;
  readonly chunkSize: number;
  readonly chunkOverlap: number;
  readonly topK: number;
  readonly store: VectorStore;
  private seq = 0;

  constructor(opts: RagOptions) {
    this.embedder = opts.embedder;
    this.chunkSize = opts.chunkSize;
    this.chunkOverlap = opts.chunkOverlap;
    this.topK = opts.topK;
    this.store = opts.store ?? new VectorStore();
  }

  /** Chunk + embed a document and add it to the index. Returns the number of chunks added. */
  async ingest(source: string, text: string): Promise<number> {
    const parts = chunkText(text, { size: this.chunkSize, overlap: this.chunkOverlap });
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
    }));
    this.store.add(chunks);
    return chunks.length;
  }

  async retrieve(query: string, k = this.topK): Promise<SearchHit[]> {
    const [vec] = await this.embedder.embed([query]);
    return this.store.search(vec, k);
  }

  async composeContext(query: string): Promise<RetrievedContext> {
    const hits = await this.retrieve(query);
    const citations: Citation[] = hits.map((h, i) => ({
      ref: i + 1,
      source: h.chunk.source,
      score: Number(h.score.toFixed(4)),
      snippet: trimSnippet(h.chunk.text, 240),
    }));
    const blocks = hits.map(
      (h, i) =>
        "[" + (i + 1) + "] source: " + h.chunk.source + " (score " + h.score.toFixed(3) + ")\n" + h.chunk.text,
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

  stats(): { docs: number; chunks: number; embedder: string } {
    const docs = new Set(this.store.chunks.map((c) => c.docId));
    return { docs: docs.size, chunks: this.store.size, embedder: this.embedder.kind };
  }

  sources(): Array<{ source: string; chunks: number }> {
    const map = new Map<string, number>();
    for (const c of this.store.chunks) map.set(c.source, (map.get(c.source) ?? 0) + 1);
    return Array.from(map.entries()).map(([source, chunks]) => ({ source, chunks }));
  }
}
