export interface Config {
  host: string;
  port: number;
  embedder: "local" | "openai";
  embeddingModel: string;
  chatModel: string;
  apiKey: string | null;
  baseUrl: string;
  topK: number;
  chunkSize: number;
  chunkOverlap: number;
  dataFile: string;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const num = (v: string | undefined, d: number): number => {
    const n = v ? Number(v) : NaN;
    return Number.isFinite(n) ? n : d;
  };
  const key = env.OPENAI_API_KEY;
  return {
    host: env.HOST ?? "127.0.0.1",
    port: num(env.PORT, 5175),
    embedder: env.EMBEDDER === "openai" ? "openai" : "local",
    embeddingModel: env.EMBEDDING_MODEL ?? "text-embedding-3-small",
    chatModel: env.CHAT_MODEL ?? "gpt-4o-mini",
    apiKey: key && key.length > 0 ? key : null,
    baseUrl: (env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, ""),
    topK: num(env.TOP_K, 4),
    chunkSize: num(env.CHUNK_SIZE, 900),
    chunkOverlap: num(env.CHUNK_OVERLAP, 150),
    dataFile: env.DATA_FILE ?? "data/index.json",
  };
}
