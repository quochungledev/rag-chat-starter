import { chunkText, normalizeWhitespace } from "./text.ts";

export type ChunkStrategy = "heading" | "fixed" | "sentence";

export interface ChunkPlanOptions {
  size: number;
  overlap: number;
  strategy?: ChunkStrategy;
}

export interface Section {
  path: string[];
  body: string;
}

/**
 * Split markdown into heading-scoped sections so each chunk can carry its
 * heading trail ("Acme Cloud plans > Team"). Small sections keep prices, limits
 * and SLA numbers from being diluted by the rest of the document.
 */
export function splitSections(text: string): Section[] {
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

function sentencePieces(text: string): string[] {
  return normalizeWhitespace(text)
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((piece) => piece.trim())
    .filter((piece) => piece.length > 0);
}

/**
 * Pack whole sentences until the budget is reached, then start the next chunk
 * with one sentence of overlap. Keeps "99.9% uptime" attached to its sentence
 * instead of cutting a window through the middle of it.
 */
function packSentences(text: string, size: number, overlapSentences: number): string[] {
  const sentences = sentencePieces(text);
  const chunks: string[] = [];
  let index = 0;
  while (index < sentences.length) {
    let end = index;
    let length = 0;
    while (end < sentences.length && (length === 0 || length + sentences[end].length + 1 <= size)) {
      length += sentences[end].length + 1;
      end += 1;
    }
    chunks.push(sentences.slice(index, end).join(" "));
    if (end >= sentences.length) break;
    index = Math.max(index + 1, end - overlapSentences);
  }
  return chunks;
}

/**
 * Three chunking strategies, used by the chunking ablation:
 *
 * - `heading`  — markdown sections, heading trail prepended, then char windows.
 *                Best precision on structured policy docs; every chunk knows
 *                which page it came from.
 * - `fixed`    — ignore structure, 900-char windows with overlap. The naive
 *                baseline; loses the heading and splits tables mid-row.
 * - `sentence` — sentence-packed windows. No heading, but no mid-sentence cuts.
 */
export function planChunks(text: string, opts: ChunkPlanOptions): string[] {
  const strategy = opts.strategy ?? "heading";
  if (strategy === "fixed") {
    return chunkText(text, { size: opts.size, overlap: opts.overlap });
  }
  if (strategy === "sentence") {
    const overlapSentences = opts.overlap > 0 ? 1 : 0;
    // This baseline deliberately ignores document structure, so heading lines
    // are dropped rather than glued onto the first sentence of a section.
    const body = normalizeWhitespace(text)
      .split("\n")
      .filter((line) => !/^#{1,6}\s/.test(line))
      .join("\n");
    return packSentences(body, opts.size, overlapSentences);
  }
  const parts: string[] = [];
  for (const section of splitSections(text)) {
    const trail = section.path.filter((name) => name.length > 0).join(" > ");
    for (const piece of chunkText(section.body, { size: opts.size, overlap: opts.overlap })) {
      parts.push(trail.length > 0 ? trail + "\n" + piece : piece);
    }
  }
  return parts;
}
