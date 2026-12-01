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
  score: number;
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
}

export interface RetrievedContext {
  prompt: string;
  citations: Citation[];
  hits: SearchHit[];
}
