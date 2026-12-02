import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig, type Config } from "./config.ts";
import { LocalHashEmbedder, OpenAIEmbedder } from "./embed.ts";
import { ExtractiveModel, OpenAICompatModel, type ChatModel } from "./llm.ts";
import { Rag } from "./rag.ts";
import { VectorStore } from "./store.ts";
import { seedDemoCorpus } from "./seed.ts";
import { runEvaluation, type EvalReport } from "./evaluation.ts";
import { INDEX_HTML } from "./ui.ts";
import type { Embedder } from "./types.ts";

export interface AppOptions {
  embedder?: Embedder;
  model?: ChatModel;
  persist?: boolean;
}

export interface App {
  server: Server;
  rag: Rag;
  model: ChatModel;
  ready: Promise<void>;
}

const MAX_BODY = 5 * 1024 * 1024;

/**
 * Deterministic answer used when the hosted model is unavailable. It quotes the
 * most on-point sentence from the top-ranked chunk instead of inventing text,
 * so the answer stays grounded even in degraded mode.
 */
export function extractiveAnswer(chunkText: string): string {
  const lines = chunkText.split("\n");
  const heading = lines.length > 1 ? lines[0] : "";
  const body = (lines.slice(1).join(" ") || chunkText).replace(/\s+/g, " ").trim();
  const sentences = body.split(/(?<=[.!?])\s+/).filter((s) => s.length > 20);
  const picked = sentences.slice(0, 2).join(" ");
  const prefix = heading ? heading.split(">").pop()!.trim() + ": " : "";
  return prefix + (picked || body.slice(0, 220));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > MAX_BODY) throw new Error("payload too large");
    chunks.push(buf);
  }
  if (total === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(data),
  });
  res.end(data);
}

export function createApp(config: Config, opts: AppOptions = {}): App {
  const embedder: Embedder =
    opts.embedder ??
    (config.embedder === "openai" && config.apiKey
      ? new OpenAIEmbedder({
          apiKey: config.apiKey,
          baseUrl: config.baseUrl,
          model: config.embeddingModel,
        })
      : new LocalHashEmbedder());

  const model: ChatModel =
    opts.model ??
    (config.apiKey
      ? new OpenAICompatModel({
          apiKey: config.apiKey,
          baseUrl: config.baseUrl,
          model: config.chatModel,
        })
      : new ExtractiveModel());

  const persist = opts.persist ?? true;
  const rag = new Rag({
    embedder,
    chunkSize: config.chunkSize,
    chunkOverlap: config.chunkOverlap,
    topK: config.topK,
  });

  const ready = (async () => {
    if (persist) {
      try {
        const raw = await readFile(config.dataFile, "utf8");
        const loaded = VectorStore.fromJSON(JSON.parse(raw));
        rag.store.chunks = loaded.chunks;
      } catch {
        /* first run: no index file yet */
      }
    }
    if (rag.store.size === 0) {
      const seeded = await seedDemoCorpus(rag);
      if (seeded > 0) await save();
    }
  })();

  let cachedEval: { report: EvalReport; at: number } | null = null;
  async function overview(): Promise<Record<string, unknown>> {
    const now = Date.now();
    if (!cachedEval || now - cachedEval.at > 30_000) {
      cachedEval = { report: await runEvaluation(rag), at: now };
    }
    return {
      ok: true,
      product: "Grounded",
      workspace: "Acme Cloud / Support knowledge",
      ...rag.stats(),
      retrievalMode: rag.retrievalMode(),
      sources: rag.sources().sort((a, b) => a.source.localeCompare(b.source)),
      eval: cachedEval.report,
    };
  }

  async function save(): Promise<void> {
    if (!persist) return;
    try {
      await mkdir(dirname(config.dataFile), { recursive: true });
      await writeFile(config.dataFile, JSON.stringify(rag.store.toJSON()), "utf8");
    } catch {
      /* best-effort persistence */
    }
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;

      if (req.method === "GET" && (path === "/" || path === "/index.html")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(INDEX_HTML);
        return;
      }

      if (req.method === "GET" && path === "/api/health") {
        sendJson(res, 200, { ok: true, ...rag.stats() });
        return;
      }

      if (req.method === "GET" && path === "/api/sources") {
        sendJson(res, 200, rag.sources());
        return;
      }

      if (req.method === "GET" && path === "/api/overview") {
        sendJson(res, 200, await overview());
        return;
      }

      if (req.method === "POST" && path === "/api/eval") {
        cachedEval = { report: await runEvaluation(rag), at: Date.now() };
        sendJson(res, 200, cachedEval.report);
        return;
      }

      if (req.method === "POST" && path === "/api/ingest") {
        const body = (await readJson(req)) as { source?: string; text?: string };
        const source = (body.source ?? "untitled").slice(0, 200);
        const text = body.text ?? "";
        if (!text.trim()) {
          sendJson(res, 400, { error: "text is required" });
          return;
        }
        const added = await rag.ingest(source, text);
        await save();
        sendJson(res, 200, { added, ...rag.stats() });
        return;
      }

      if (req.method === "POST" && path === "/api/reset") {
        rag.store.clear();
        await save();
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === "POST" && path === "/api/chat") {
        const body = (await readJson(req)) as { message?: string };
        const message = (body.message ?? "").trim();
        if (!message) {
          sendJson(res, 400, { error: "message is required" });
          return;
        }
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
        });
        const send = (obj: unknown): void => {
          res.write("data: " + JSON.stringify(obj) + "\n\n");
        };
        let ctx: Awaited<ReturnType<typeof rag.composeContext>> | null = null;
        let streamed = 0;
        try {
          ctx = await rag.composeContext(message);
          send({ type: "context", citations: ctx.citations });
          const messages = rag.buildMessages(message, ctx);
          for await (const delta of model.stream(messages)) {
            streamed += delta.length;
            send({ type: "token", value: delta });
          }
          send({ type: "done" });
        } catch (err) {
          // Degrade instead of failing the request: the product must stay useful
          // when the hosted model is down, rate-limited, or misconfigured.
          const reason = err instanceof Error ? err.message : String(err);
          if (ctx && ctx.hits.length > 0) {
            if (streamed === 0) {
              for (const chunk of extractiveAnswer(ctx.hits[0].chunk.text).match(/.{1,24}/gs) ?? []) {
                send({ type: "token", value: chunk });
              }
            }
            send({ type: "degraded", reason: reason.slice(0, 160) });
          } else {
            send({ type: "error", message: reason });
          }
        }
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }

      sendJson(res, 404, { error: "not found" });
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
      } else {
        res.end();
      }
    }
  });

  return { server, rag, model, ready };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const config = loadConfig();
  const app = createApp(config);
  await app.ready;
  app.server.listen(config.port, config.host, () => {
    console.log("rag-chat-starter \u2192 http://" + config.host + ":" + config.port);
    console.log("embedder:", app.rag.embedder.kind, "| mode:", config.apiKey ? "openai" : "offline-extractive");
  });
}
