import { chunkText, normalizeWhitespace, stableId } from "./text.ts";
import { DEFAULT_WEIGHTS, hybridRank, type HitGate, type RankWeights } from "./retrieval.ts";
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

interface Section {
  path: string[];
  body: string;
}

/**
 * Split markdown into heading-scoped sections so each chunk can carry its
 * heading trail ("Acme Cloud plans > Team"). Small sections keep prices, limits
 * and SLA numbers from being diluted by the rest of the document.
 */
function splitSections(text: string): Section[] {
  const lines = normalizeWhitespace(text).split("\n");
  const stack: string[] = [];
  const sections: Section[] = [];
  let buffer: string[] = [];
  const flush = (): void => {
    const body = buffer.join("\n").trim();
    if (body.length > 0) sections.push({ path: [...stack], body });
    buffer = [];
  };
  for (const line of lines) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const level = heading[1].length;
      stack.length = Math.max(0, Math.min(stack.length, level - 1));
      stack[level - 1] = heading[2].trim();
      stack.length = level;
      continue;
    }
    buffer.push(line);
  }
  flush();
  return sections.length > 0 ? sections : [{ path: [], body: normalizeWhitespace(text) }];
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
    const parts: string[] = [];
    for (const section of splitSections(text)) {
      const trail = section.path.filter((name) => name.length > 0).join(" > ");
      for (const piece of chunkText(section.body, { size: this.chunkSize, overlap: this.chunkOverlap })) {
        parts.push(trail.length > 0 ? trail + "\n" + piece : piece);
      }
    }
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

  async retrieve(
    query: string,
    k = this.topK,
    weights: RankWeights = DEFAULT_WEIGHTS,
    gate: HitGate = "adaptive",
  ): Promise<SearchHit[]> {
    const [vec] = await this.embedder.embed([query]);
    return hybridRank(this.store.chunks, vec, query, k, weights, gate);
  }

  async composeContext(query: string): Promise<RetrievedContext> {
    const hits = await this.retrieve(query);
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

  stats(): { docs: number; chunks: number; embedder: string } {
    const docs = new Set(this.store.chunks.map((c) => c.docId));
    return { docs: docs.size, chunks: this.store.size, embedder: this.embedder.kind };
  }

  sources(): Array<{ source: string; chunks: number }> {
    const map = new Map<string, number>();
    for (const c of this.store.chunks) map.set(c.source, (map.get(c.source) ?? 0) + 1);
    return Array.from(map.entries()).map(([source, chunks]) => ({ source, chunks }));
  }

  retrievalMode(): string {
    return "hybrid: bm25 30% · vector 18% · evidence 18% · heading 16% · coverage 10% · phrase 8%";
  }
}
