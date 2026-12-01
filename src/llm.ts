import type { ChatMessage } from "./types.ts";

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

/**
 * Offline fallback: turns retrieved context into a grounded, cited answer
 * so the app is fully usable without an API key (great for demos/tests).
 */
export class ExtractiveModel implements ChatModel {
  async *stream(messages: ChatMessage[]): AsyncGenerator<string> {
    const system = messages.find((m) => m.role === "system")?.content ?? "";
    const question = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const blocks: Array<{ ref: string; source: string; text: string }> = [];
    for (const m of system.matchAll(BLOCK_RE)) {
      blocks.push({ ref: m[1], source: m[2].replace(/\s*\(score[^)]*\)\s*$/, "").trim(), text: m[3] });
    }
    let answer: string;
    if (blocks.length === 0) {
      answer =
        "I could not find anything relevant in the indexed documents for \"" + question + "\". " +
        "Try ingesting more material first.";
    } else {
      const lines: string[] = ["Here is what I found in your documents:"];
      for (const b of blocks.slice(0, 3)) {
        const flat = b.text.replace(/\s+/g, " ").trim();
        const sentences = flat.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
        lines.push("");
        lines.push("[" + b.ref + "] " + b.source + " \u2014 " + sentences);
      }
      lines.push("");
      lines.push("(Offline extractive mode. Set OPENAI_API_KEY for full LLM-generated answers.)");
      answer = lines.join("\n");
    }
    for (const token of answer.match(/.{1,24}/gs) ?? [answer]) {
      yield token;
    }
  }
}
