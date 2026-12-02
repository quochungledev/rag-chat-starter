export function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const STOPWORDS = new Set([
  "the", "a", "an", "of", "to", "in", "on", "at", "by", "for", "from", "with", "and", "or",
  "is", "are", "was", "were", "be", "been", "being", "do", "does", "did", "can", "could",
  "would", "should", "will", "shall", "may", "might", "must", "i", "you", "your", "we", "our",
  "it", "its", "this", "that", "these", "those", "there", "here", "how", "what", "when",
  "where", "which", "who", "whom", "why", "much", "many", "get", "got", "have", "has", "had",
  "if", "not", "no", "yes", "any", "all", "some", "my", "me", "us", "they", "them", "their",
]);

export function tokenize(text: string): string[] {
  return normalizeWhitespace(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter((t) => t.length >= 2 && t.length <= 40 && !STOPWORDS.has(t))
    .map(foldPlural);
}

/** Light plural folding so "plans"/"plan" and "seats"/"seat" line up. */
export function foldPlural(token: string): string {
  if (token.length < 4 || !token.endsWith("s")) return token;
  if (token.endsWith("ss") || token.endsWith("us") || token.endsWith("is")) return token;
  return token.slice(0, -1);
}

export interface ChunkOptions {
  size: number;
  overlap: number;
}

/** Split text into overlapping chunks, preferring paragraph/sentence boundaries. */
export function chunkText(text: string, opts: ChunkOptions): string[] {
  const clean = normalizeWhitespace(text);
  if (clean.length === 0) return [];
  const size = Math.max(50, opts.size);
  const overlap = Math.min(Math.max(0, opts.overlap), Math.floor(size / 2));
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(clean.length, start + size);
    if (end < clean.length) {
      const slice = clean.slice(start, end);
      const lastBreak = Math.max(
        slice.lastIndexOf("\n\n"),
        slice.lastIndexOf(". "),
        slice.lastIndexOf("\n"),
      );
      if (lastBreak > size * 0.5) end = start + lastBreak + 1;
    }
    const piece = clean.slice(start, end).trim();
    if (piece.length > 0) chunks.push(piece);
    if (end >= clean.length) break;
    start = end - overlap;
  }
  return chunks;
}

/** Deterministic short id from arbitrary input (FNV-1a variants). */
export function stableId(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = ((h1 ^ c) * 0x01000193) >>> 0;
    h2 = (h2 + c * (i + 1)) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}
