import { tokenize } from "./text.ts";
import type { Embedder } from "./types.ts";

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

/**
 * Deterministic, offline bag-of-words embedder using feature hashing.
 * Zero dependencies; good enough for keyword-overlap retrieval and tests.
 */
export class LocalHashEmbedder implements Embedder {
  readonly kind = "local-hash";
  readonly dim: number;

  constructor(dim = 256) {
    this.dim = Math.max(32, dim);
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.embedOne(t));
  }

  private embedOne(text: string): number[] {
    const v = new Array<number>(this.dim).fill(0);
    for (const tok of tokenize(text)) {
      const h = hash32(tok);
      const idx = (h >>> 0) % this.dim;
      const sign = (h & 0x80000000) === 0 ? 1 : -1;
      v[idx] += sign;
    }
    let norm = 0;
    for (const x of v) norm += x * x;
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < v.length; i++) v[i] = v[i] / norm;
    return v;
  }
}

export interface OpenAIEmbedderOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  dim?: number;
}

export class OpenAIEmbedder implements Embedder {
  readonly kind = "openai";
  readonly dim: number;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(opts: OpenAIEmbedderOptions) {
    this.apiKey = opts.apiKey;
    this.baseUrl = opts.baseUrl;
    this.model = opts.model;
    this.dim = opts.dim ?? 1536;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const res = await fetch(this.baseUrl + "/embeddings", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + this.apiKey,
      },
      body: JSON.stringify({ model: this.model, input: texts }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error("embedding request failed: " + res.status + " " + body.slice(0, 300));
    }
    const json = (await res.json()) as { data: Array<{ embedding: number[] }> };
    return json.data.map((d) => d.embedding);
  }
}
