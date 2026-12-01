import test from "node:test";
import assert from "node:assert/strict";
import { Rag } from "../src/rag.ts";
import { LocalHashEmbedder } from "../src/embed.ts";

function makeRag(): Rag {
  return new Rag({ embedder: new LocalHashEmbedder(), chunkSize: 500, chunkOverlap: 50, topK: 3 });
}

test("ingest adds chunks and stats reflect documents", async () => {
  const rag = makeRag();
  const n = await rag.ingest("pricing.md", "The Pro plan costs $49 per month. The Team plan costs $199 per month.");
  assert.ok(n >= 1);
  const stats = rag.stats();
  assert.equal(stats.docs, 1);
  assert.equal(stats.chunks, n);
});

test("retrieval returns the most relevant document", async () => {
  const rag = makeRag();
  await rag.ingest("pricing.md", "The Pro plan costs $49 per month and includes unlimited projects.");
  await rag.ingest("refunds.md", "Refunds are processed within 30 days of purchase for annual subscribers.");

  const hits = await rag.retrieve("how much does the pro plan cost", 2);
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].chunk.source, "pricing.md");
});

test("composeContext builds citations and a grounded prompt", async () => {
  const rag = makeRag();
  await rag.ingest("faq.md", "Support replies within one business day. Enterprise plans get a dedicated Slack channel.");
  const ctx = await rag.composeContext("enterprise support");
  assert.ok(ctx.hits.length >= 1);
  assert.equal(ctx.citations[0].ref, 1);
  assert.ok(ctx.prompt.includes("[1] source: faq.md"));
});

test("buildMessages includes context in system prompt", async () => {
  const rag = makeRag();
  await rag.ingest("a.md", "Alpha beta gamma.");
  const ctx = await rag.composeContext("alpha");
  const messages = rag.buildMessages("what is alpha?", ctx);
  assert.equal(messages[0].role, "system");
  assert.ok(messages[0].content.includes("CONTEXT:"));
  assert.equal(messages[1].role, "user");
});
