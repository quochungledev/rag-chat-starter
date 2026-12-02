import type { ChatMessage } from "./types.ts";
import { tokenize } from "./text.ts";

export interface ChatModel {
  stream(messages: ChatMessage[]): AsyncGenerator<string>;
}

export interface OpenAICompatOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  temperature?: number;
}

/** Streams tokens from any OpenAI-compatible /chat/completions endpoint (SSE). */
export class OpenAICompatModel implements ChatModel {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly temperature: number;

  constructor(opts: OpenAICompatOptions) {
    this.apiKey = opts.apiKey;
    this.baseUrl = opts.baseUrl;
    this.model = opts.model;
    this.temperature = opts.temperature ?? 0.2;
  }

  async *stream(messages: ChatMessage[]): AsyncGenerator<string> {
    const res = await fetch(this.baseUrl + "/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + this.apiKey,
      },
      body: JSON.stringify({
        model: this.model,
        messages,
        stream: true,
        temperature: this.temperature,
      }),
    });
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => "");
      throw new Error("chat request failed: " + res.status + " " + body.slice(0, 300));
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx = buf.indexOf("\n\n");
      while (idx >= 0) {
        const frame = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of frame.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") return;
          try {
            const j = JSON.parse(data);
            const delta = j?.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta.length > 0) yield delta;
          } catch {
            /* ignore malformed keep-alive frames */
          }
        }
        idx = buf.indexOf("\n\n");
      }
    }
  }
}

const BLOCK_RE = /\[(\d+)\]\s*source:\s*([^\n]+)\n([\s\S]*?)(?=\n\n---\n\n|$)/g;

interface ExtractiveBlock {
  ref: string;
  source: string;
  text: string;
}

function splitBlock(text: string): { head: string; body: string } {
  const lines = text.trim().split(/\n+/);
  const head = lines.length > 1 ? lines[0].split(">").pop()!.trim() : "";
  const body = (lines.length > 1 ? lines.slice(1).join(" ") : lines[0])
    .replace(/\s+/g, " ")
    .trim();
  return { head, body };
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 30);
}

function overlapScore(sentence: string, clauseTerms: string[]): number {
  if (clauseTerms.length === 0) return 0;
  const words = new Set(tokenize(sentence));
  let hits = 0;
  for (const term of clauseTerms) if (words.has(term)) hits += 1;
  return hits / clauseTerms.length;
}

/**
 * Offline answer composer. Single questions get a tight extract from the
 * top-ranked chunk; multi-part questions ("... SSO, and what SLA ...") get one
 * best-matching sentence per clause, so the answer covers both halves without
 * padding the reply with unrelated text from lower-ranked chunks.
 */
export function composeExtractiveAnswer(blocks: ExtractiveBlock[], question: string): string {
  if (blocks.length === 0) {
    return (
      "I could not find anything relevant in the indexed documents for \"" +
      question +
      "\". Try ingesting more material first."
    );
  }

  const clauses = question
    .split(/\?|;|\band\b/gi)
    .map((clause) => tokenize(clause))
    .filter((terms) => terms.length > 0);
  const primary = splitBlock(blocks[0].text);

  if (clauses.length < 2) {
    const first = splitSentences(primary.body).slice(0, 2);
    const body = first.length > 0 ? first.join(" ") : primary.body;
    return (primary.head ? primary.head + ": " : "") + body;
  }

  const candidates = blocks.flatMap((block, blockIndex) => {
    const parsed = splitBlock(block.text);
    return splitSentences(parsed.body).map((sentence, sentenceIndex) => ({
      sentence,
      head: parsed.head,
      source: block.source,
      blockIndex,
      sentenceIndex,
    }));
  });

  const used = new Set<string>();
  const picked: typeof candidates = [];
  for (const clause of clauses) {
    let best: (typeof candidates)[number] | null = null;
    let bestScore = 0;
    for (const candidate of candidates) {
      if (used.has(candidate.sentence)) continue;
      const overlap = overlapScore(candidate.sentence, clause);
      const rankBonus = 0.12 / (candidate.blockIndex + 1);
      const score = overlap + rankBonus;
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    // 0.34 means at least one distinctive clause term matched, or a very
    // highly-ranked sentence. Below that we fall back to the primary chunk.
    if (best && bestScore >= 0.34) {
      used.add(best.sentence);
      picked.push(best);
    }
  }

  if (picked.length < 2) {
    const first = splitSentences(primary.body).slice(0, 2);
    const body = first.length > 0 ? first.join(" ") : primary.body;
    return (primary.head ? primary.head + ": " : "") + body;
  }

  return picked
    .slice(0, 3)
    .map((item) => (item.head ? item.head + ": " : "") + item.sentence)
    .join(" ");
}

/**
 * Offline fallback: turns retrieved context into a grounded, cited answer
 * so the app is fully usable without an API key (great for demos/tests).
 */
export class ExtractiveModel implements ChatModel {
  async *stream(messages: ChatMessage[]): AsyncGenerator<string> {
    const system = messages.find((m) => m.role === "system")?.content ?? "";
    const question = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const blocks: ExtractiveBlock[] = [];
    for (const m of system.matchAll(BLOCK_RE)) {
      blocks.push({ ref: m[1], source: m[2].replace(/\s*\([^)]*\)\s*$/, "").trim(), text: m[3] });
    }
    const answer = composeExtractiveAnswer(blocks, question);
    for (const token of answer.match(/.{1,24}/gs) ?? [answer]) {
      yield token;
      // GROUNDED_DEMO=1 paces the offline stream so screen recordings show the
      // token-by-token behaviour instead of one instant frame.
      if (process.env.GROUNDED_DEMO === "1") {
        await new Promise((resolve) => setTimeout(resolve, 110));
      }
    }
  }
}
