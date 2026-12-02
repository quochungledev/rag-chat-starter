import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig, type Config } from "./config.ts";
import { LocalHashEmbedder, OpenAIEmbedder } from "./embed.ts";
import { redactPIIString } from "./guard.ts";
import { ExtractiveModel, OpenAICompatModel, type ChatModel } from "./llm.ts";
import { Rag } from "./rag.ts";
import { VectorStore } from "./store.ts";
import { seedDemoCorpus } from "./seed.ts";
import {
  runAblation,
  runChunkingAblation,
  runEvaluation,
  type AblationRow,
  type ChunkingRow,
  type EvalReport,
} from "./evaluation.ts";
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
const MAX_TRACES = 200;

export interface TraceEntry {
  id: string;
  at: string;
  question: string;
  topSource: string | null;
  topScore: number;
  citations: number;
  tokens: number;
  retrievalMs: number;
  totalMs: number;
  degraded: boolean;
  feedback: "up" | "down" | null;
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1) + 0.5));
  return Number(sorted[idx].toFixed(1));
}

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
    strategy: config.chunkStrategy,
    vectorSignal: config.vectorSignal,
    rerank: config.rerank,
    rerankWeight: config.rerankWeight,
  });

  const ready = (async () => {
    if (persist) {
      try {
        const raw = await readFile(config.dataFile, "utf8");
        const loaded = VectorStore.fromJSON(JSON.parse(raw));
        rag.store.chunks = loaded.chunks;
        rag.refresh();
      } catch {
        /* first run: no index file yet */
      }
    }
    if (rag.store.size === 0) {
      const seeded = await seedDemoCorpus(rag);
      if (seeded > 0) await save();
    }
  })();

  type EvalCache = { report: EvalReport; ablation: AblationRow[]; chunking: ChunkingRow[]; at: number };
  let cachedEval: EvalCache | null = null;
  const refreshEval = async (): Promise<EvalCache> => ({
    report: await runEvaluation(rag),
    ablation: await runAblation(rag),
    chunking: await runChunkingAblation(),
    at: Date.now(),
  });
  const traces: TraceEntry[] = [];
  const counters = { requests: 0, chat: 0, degraded: 0, refused: 0, tokens: 0, feedbackUp: 0, feedbackDown: 0 };
  let traceSeq = 0;

  function recordTrace(entry: TraceEntry): void {
    traces.unshift(entry);
    if (traces.length > MAX_TRACES) traces.length = MAX_TRACES;
  }

  async function overview(): Promise<Record<string, unknown>> {
    const now = Date.now();
    if (!cachedEval || now - cachedEval.at > 30_000) {
      cachedEval = await refreshEval();
    }
    const bench = cachedEval;
    return {
      ok: true,
      product: "Grounded",
      workspace: "Acme Cloud / Support knowledge",
      ...rag.stats(),
      retrievalMode: rag.retrievalMode(),
      rerankWeight: rag.rerankWeight,
      sources: rag.sources().sort((a, b) => a.source.localeCompare(b.source)),
      eval: bench.report,
      ablation: bench.ablation,
      chunking: bench.chunking,
      guard: {
        // Chunks quarantined at ingest; never returned by retrieval.
        poisonedChunks: rag.stats().poisoned,
        policy: "instruction-like uploads are flagged at ingest and excluded from retrieval",
        pii: "trace fields are redacted before they are written",
      },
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
      const startedAt = performance.now();
      res.on("finish", () => {
        counters.requests += 1;
        if (process.env.GROUNDED_SILENT === "1") return;
        console.log(
          JSON.stringify({
            t: new Date().toISOString(),
            method: req.method,
            path,
            status: res.statusCode,
            ms: Math.round(performance.now() - startedAt),
          }),
        );
      });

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

      if (req.method === "GET" && path === "/api/traces") {
        const latencies = traces.map((t) => t.retrievalMs);
        sendJson(res, 200, {
          traces,
          count: traces.length,
          p50Ms: quantile(latencies, 0.5),
          p95Ms: quantile(latencies, 0.95),
        });
        return;
      }

      if (req.method === "GET" && path === "/api/metrics") {
        const report = cachedEval?.report;
        const lines = [
          "# HELP grounded_documents Number of indexed source documents",
          "# TYPE grounded_documents gauge",
          "grounded_documents " + rag.stats().docs,
          "# HELP grounded_chunks Number of embedded chunks in the index",
          "# TYPE grounded_chunks gauge",
          "grounded_chunks " + rag.stats().chunks,
          "# HELP grounded_requests_total HTTP requests served",
          "# TYPE grounded_requests_total counter",
          "grounded_requests_total " + counters.requests,
          "# HELP grounded_chat_requests_total Chat requests streamed",
          "# TYPE grounded_chat_requests_total counter",
          "grounded_chat_requests_total " + counters.chat,
          "# HELP grounded_degraded_total Answers served by the extractive fallback",
          "# TYPE grounded_degraded_total counter",
          "grounded_degraded_total " + counters.degraded,
          "# HELP grounded_refusals_total Questions refused for lack of evidence",
          "# TYPE grounded_refusals_total counter",
          "grounded_refusals_total " + counters.refused,
          "# HELP grounded_eval_hit_at_k Golden-set retrieval hit rate",
          "# TYPE grounded_eval_hit_at_k gauge",
          "grounded_eval_hit_at_k " + (report ? report.hitAtK : 0),
          "# HELP grounded_eval_citation_precision Golden-set citation@1 rate",
          "# TYPE grounded_eval_citation_precision gauge",
          "grounded_eval_citation_precision " + (report ? report.citationPrecision : 0),
          "# HELP grounded_feedback_total Operator feedback on streamed answers",
          "# TYPE grounded_feedback_total counter",
          'grounded_feedback_total{verdict="up"} ' + counters.feedbackUp,
          'grounded_feedback_total{verdict="down"} ' + counters.feedbackDown,
          "# HELP grounded_answer_tokens_total Characters streamed to users",
          "# TYPE grounded_answer_tokens_total counter",
          "grounded_answer_tokens_total " + counters.tokens,
          "",
        ];
        res.writeHead(200, { "content-type": "text/plain; version=0.0.4; charset=utf-8" });
        res.end(lines.join("\n"));
        return;
      }

      if (req.method === "DELETE" && path === "/api/documents") {
        const source = (url.searchParams.get("source") ?? "").trim();
        if (!source) {
          sendJson(res, 400, { error: "source is required" });
          return;
        }
        const removed = rag.store.removeSource(source);
        if (removed === 0) {
          sendJson(res, 404, { error: "source not found", source });
          return;
        }
        cachedEval = null;
        await save();
        sendJson(res, 200, { ok: true, source, removed, ...rag.stats() });
        return;
      }

      if (req.method === "POST" && path === "/api/eval") {
        cachedEval = await refreshEval();
        sendJson(res, 200, cachedEval.report);
        return;
      }

      if (req.method === "POST" && path === "/api/feedback") {
        const body = (await readJson(req)) as { id?: string; verdict?: string };
        const verdict = body.verdict === "down" ? "down" : body.verdict === "up" ? "up" : null;
        const trace = traces.find((entry) => entry.id === body.id);
        if (!verdict || !trace) {
          sendJson(res, 404, { error: "unknown trace or verdict" });
          return;
        }
        if (trace.feedback !== verdict) {
          if (trace.feedback === "up") counters.feedbackUp -= 1;
          if (trace.feedback === "down") counters.feedbackDown -= 1;
          if (verdict === "up") counters.feedbackUp += 1;
          else counters.feedbackDown += 1;
        }
        trace.feedback = verdict;
        sendJson(res, 200, { ok: true, id: trace.id, feedback: trace.feedback, up: counters.feedbackUp, down: counters.feedbackDown });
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
        let retrievalMs = 0;
        let degraded = false;
        const traceId = "t" + ++traceSeq;
        counters.chat += 1;
        try {
          const retrievalStarted = performance.now();
          ctx = await rag.composeContext(message);
          retrievalMs = performance.now() - retrievalStarted;
          if (ctx.citations.length === 0) counters.refused += 1;
          send({ type: "context", citations: ctx.citations, traceId });
          const messages = rag.buildMessages(message, ctx);
          for await (const delta of model.stream(messages)) {
            streamed += delta.length;
            counters.tokens += delta.length;
            send({ type: "token", value: delta });
          }
          send({ type: "done" });
        } catch (err) {
          // Degrade instead of failing the request: the product must stay useful
          // when the hosted model is down, rate-limited, or misconfigured.
          const reason = err instanceof Error ? err.message : String(err);
          degraded = true;
          counters.degraded += 1;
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
        const top = ctx && ctx.hits.length > 0 ? ctx.hits[0] : null;
        recordTrace({
          id: traceId,
          at: new Date().toISOString(),
          question: redactPIIString(message).slice(0, 240),
          topSource: top ? top.chunk.source : null,
          topScore: top ? Number(top.score.toFixed(4)) : 0,
          citations: ctx ? ctx.citations.length : 0,
          tokens: streamed,
          retrievalMs: Number(retrievalMs.toFixed(1)),
          totalMs: Number((performance.now() - startedAt).toFixed(1)),
          degraded,
          feedback: null,
        });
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
