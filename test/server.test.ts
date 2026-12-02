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
