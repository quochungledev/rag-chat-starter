import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server.ts";
import { loadConfig } from "../src/config.ts";

process.env.GROUNDED_SILENT = "1";

test("server ingests a document and streams a cited SSE answer", async () => {
  const config = { ...loadConfig({}), port: 0 };
  const app = createApp(config, { persist: false });
  await app.ready;
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", () => resolve()));
  const address = app.server.address() as AddressInfo;
  const base = "http://127.0.0.1:" + address.port;

  try {
    const health = await fetch(base + "/api/health");
    const h = (await health.json()) as { ok: boolean; chunks: number };
    assert.equal(h.ok, true);

    const ing = await fetch(base + "/api/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: "faq.txt",
        text: "Refunds are available within 30 days. The Pro plan costs $49 per month.",
      }),
    });
    const ingJson = (await ing.json()) as { added: number };
    assert.ok(ingJson.added >= 1);

    const chat = await fetch(base + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "How much is the Pro plan?" }),
    });
    const text = await chat.text();
    assert.match(text, /"type":"context"/);
    assert.match(text, /faq\.txt/);
    assert.match(text, /\$49/);
    assert.match(text, /"type":"token"/);
    assert.match(text, /\[DONE\]/);

    const reset = await fetch(base + "/api/reset", { method: "POST" });
    assert.equal(reset.status, 200);
  } finally {
    await new Promise<void>((resolve) => app.server.close(() => resolve()));
  }
});

test("documents can be deleted and traces/metrics report live state", async () => {
  const config = { ...loadConfig({}), port: 0 };
  const app = createApp(config, { persist: false });
  await app.ready;
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", () => resolve()));
  const address = app.server.address() as AddressInfo;
  const base = "http://127.0.0.1:" + address.port;

  try {
    app.rag.store.clear();
    await fetch(base + "/api/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: "notes.md",
        text: "The onboarding period for Enterprise lasts 14 days.",
      }),
    });
    await (
      await fetch(base + "/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "How long is Enterprise onboarding?" }),
      })
    ).text();

    const traces = (await (await fetch(base + "/api/traces")).json()) as {
      count: number;
      traces: Array<{ question: string; topSource: string | null; retrievalMs: number }>;
    };
    assert.equal(traces.count, 1);
    assert.equal(traces.traces[0].topSource, "notes.md");
    assert.ok(traces.traces[0].retrievalMs >= 0);

    const metrics = await (await fetch(base + "/api/metrics")).text();
    assert.match(metrics, /grounded_documents 1/);
    assert.match(metrics, /grounded_chat_requests_total 1/);

    const del = await fetch(base + "/api/documents?source=notes.md", { method: "DELETE" });
    assert.equal(del.status, 200);
    const delJson = (await del.json()) as { removed: number; docs: number };
    assert.ok(delJson.removed >= 1);
    assert.equal(delJson.docs, 0);

    const missing = await fetch(base + "/api/documents?source=notes.md", { method: "DELETE" });
    assert.equal(missing.status, 404);
  } finally {
    await new Promise<void>((resolve) => app.server.close(() => resolve()));
  }
});

test("answer feedback updates traces and exposes the ablation benchmark", async () => {
  const config = { ...loadConfig({}), port: 0 };
  const app = createApp(config, { persist: false });
  await app.ready;
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", () => resolve()));
  const address = app.server.address() as AddressInfo;
  const base = "http://127.0.0.1:" + address.port;

  try {
    app.rag.store.clear();
    await fetch(base + "/api/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: "plans.md",
        text: "The Pro plan costs $49 per month and includes 20 seats.",
      }),
    });

    const answer = await (
      await fetch(base + "/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "How much is Pro?" }),
      })
    ).text();
    const traceId = answer.match(/"traceId":"(t\d+)"/)?.[1];
    assert.ok(traceId, "context event should carry a trace id");

    const up = await fetch(base + "/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: traceId, verdict: "up" }),
    });
    assert.equal(up.status, 200);
    const upJson = (await up.json()) as { feedback: string; up: number; down: number };
    assert.equal(upJson.feedback, "up");
    assert.equal(upJson.up, 1);

    const flip = await fetch(base + "/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: traceId, verdict: "down" }),
    });
    const flipJson = (await flip.json()) as { feedback: string; up: number; down: number };
    assert.equal(flipJson.feedback, "down");
    assert.equal(flipJson.up, 0);
    assert.equal(flipJson.down, 1);

    const missing = await fetch(base + "/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "t999", verdict: "up" }),
    });
    assert.equal(missing.status, 404);

    const traces = (await (await fetch(base + "/api/traces")).json()) as {
      traces: Array<{ id: string; feedback: string | null }>;
    };
    assert.equal(traces.traces[0].id, traceId);
    assert.equal(traces.traces[0].feedback, "down");

    const metrics = await (await fetch(base + "/api/metrics")).text();
    assert.match(metrics, /grounded_feedback_total\{verdict="up"\} 0/);
    assert.match(metrics, /grounded_feedback_total\{verdict="down"\} 1/);

    const overview = (await (await fetch(base + "/api/overview")).json()) as {
      ablation: Array<{ id: string; verbatim: { citationAt1: number } }>;
    };
    assert.deepEqual(
      overview.ablation.map((row) => row.id),
      ["bm25", "dense", "tfidf", "hybrid-hash", "hybrid", "hybrid-rerank"],
    );
    const hybrid = overview.ablation.find((row) => row.id === "hybrid")!;
    assert.ok(hybrid.verbatim.citationAt1 > 0, "shipped profile should cite at rank 1 on verbatim cases");
  } finally {
    await new Promise<void>((resolve) => app.server.close(() => resolve()));
  }
});

test("follow-ups are rewritten inside a session and a new session starts clean", async () => {
  const config = { ...loadConfig({}), port: 0 };
  const app = createApp(config, { persist: false });
  await app.ready;
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", () => resolve()));
  const address = app.server.address() as AddressInfo;
  const base = "http://127.0.0.1:" + address.port;

  async function ask(message: string, sessionId?: string) {
    const res = await fetch(base + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message, sessionId }),
    });
    const text = await res.text();
    let context: {
      type: string;
      sessionId: string;
      standalone: string;
      rewritten: boolean;
      reason: string;
      citations: Array<{ source: string }>;
    } | null = null;
    for (const frame of text.split("\n\n")) {
      const line = frame.split("\n").find((row) => row.startsWith("data: "));
      if (!line) continue;
      const payload = line.slice(6).trim();
      if (payload === "[DONE]") continue;
      const parsed = JSON.parse(payload);
      if (parsed.type === "context") context = parsed;
    }
    assert.ok(context, "context frame should be present");
    return context!;
  }

  try {
    app.rag.store.clear();
    await fetch(base + "/api/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: "sla.md",
        text: "# Uptime SLA\n\nEnterprise gets a 99.9% uptime SLA and a status page. Team gets a 99.5% uptime SLA. Both plans expose the same status page.",
      }),
    });

    const first = await ask("What uptime SLA does Enterprise include?");
    assert.equal(first.rewritten, false);
    assert.equal(first.reason, "first turn");
    assert.ok(first.sessionId);
    assert.ok(first.citations.length > 0);

    const second = await ask("What about Team?", first.sessionId);
    assert.equal(second.rewritten, true);
    assert.equal(second.sessionId, first.sessionId);
    assert.match(second.standalone, /Enterprise/);
    assert.match(second.standalone, /Team/);

    const convo = (await (await fetch(base + "/api/conversations/" + first.sessionId)).json()) as {
      id: string;
      turns: Array<{ question: string; standalone: string; answer: string }>;
    };
    assert.equal(convo.turns.length, 2);
    assert.match(convo.turns[1].standalone, /What about Team\?/);
    assert.ok(convo.turns[1].answer.length > 0);

    const fresh = await ask("What about Team?");
    assert.equal(fresh.rewritten, false);
    assert.notEqual(fresh.sessionId, first.sessionId);

    const traces = (await (await fetch(base + "/api/traces")).json()) as {
      count: number;
      rewrites: number;
      traces: Array<{ rewritten: boolean; standalone: string }>;
    };
    assert.equal(traces.count, 3);
    assert.equal(traces.rewrites, 1);
    assert.equal(traces.traces[1].rewritten, true);
  } finally {
    await new Promise<void>((resolve) => app.server.close(() => resolve()));
  }
});

test("a degraded turn is still persisted so the next follow-up fuses", async () => {
  const config = { ...loadConfig({}), port: 0 };
  // A model that always fails exercises the extractive-fallback path.
  const brokenModel = {
    // eslint-disable-next-line require-yield
    async *stream(): AsyncGenerator<string> {
      throw new Error("upstream 503");
    },
  };
  const app = createApp(config, { persist: false, model: brokenModel });
  await app.ready;
  await new Promise<void>((resolve) => app.server.listen(0, "127.0.0.1", () => resolve()));
  const address = app.server.address() as AddressInfo;
  const base = "http://127.0.0.1:" + address.port;

  async function ask(message: string, sessionId?: string) {
    const res = await fetch(base + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message, sessionId }),
    });
    const text = await res.text();
    let context: { sessionId: string; rewritten: boolean; reason: string } | null = null;
    for (const frame of text.split("\n\n")) {
      const line = frame.split("\n").find((row) => row.startsWith("data: "));
      if (!line) continue;
      const payload = line.slice(6).trim();
      if (payload === "[DONE]") continue;
      const parsed = JSON.parse(payload);
      if (parsed.type === "context") context = parsed;
    }
    assert.ok(context, "context frame should be present");
    return context!;
  }

  try {
    app.rag.store.clear();
    await fetch(base + "/api/ingest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: "refunds.md",
        text: "Refunds and cancellation\n\nAnnual subscribers can request a refund within 30 days. Monthly subscriptions are non-refundable.",
      }),
    });

    const first = await ask("How long do annual subscribers have to request a refund?");
    assert.equal(first.reason, "first turn");

    const second = await ask("And monthly?", first.sessionId);
    assert.equal(second.sessionId, first.sessionId);
    assert.equal(second.rewritten, true);
    assert.equal(second.reason, "follow-up cue");

    const convo = (await (await fetch(base + "/api/conversations/" + first.sessionId)).json()) as {
      turns: Array<{ answer: string }>;
    };
    assert.equal(convo.turns.length, 2);
    assert.ok(convo.turns[0].answer.length > 0);
  } finally {
    await new Promise<void>((resolve) => app.server.close(() => resolve()));
  }
});
