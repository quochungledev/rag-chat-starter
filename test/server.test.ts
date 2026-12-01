import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server.ts";
import { loadConfig } from "../src/config.ts";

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
