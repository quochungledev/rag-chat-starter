export type Role = "system" | "user" | "assistant";

export interface ChatMessage {
  role: Role;
  content: string;
}

export interface Chunk {
  id: string;
  docId: string;
  source: string;
  index: number;
  text: string;
  vector: number[];
}

export interface SearchHit {
  chunk: Chunk;
  /** Final hybrid score in the 0..1 range. */
  score: number;
  vectorScore: number;
  lexicalScore: number;
  coverage: number;
  phraseBoost: number;
  titleBoost: number;
  /** IDF-weighted share of the question's terms that the chunk actually contains. */
  evidence: number;
}

export interface Embedder {
  readonly kind: string;
  readonly dim: number;
  embed(texts: string[]): Promise<number[][]>;
}

export interface Citation {
  ref: number;
  source: string;
  score: number;
  snippet: string;
  vectorScore: number;
  lexicalScore: number;
  coverage: number;
  evidence: number;
}

export interface RetrievedContext {
  prompt: string;
  citations: Citation[];
  hits: SearchHit[];
}
