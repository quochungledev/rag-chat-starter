import test from "node:test";
import assert from "node:assert/strict";
import { Rag } from "../src/rag.ts";
import { LocalHashEmbedder } from "../src/embed.ts";
import { seedDemoCorpus } from "../src/seed.ts";
import { runEvaluation, EVAL_CASES } from "../src/evaluation.ts";
import { hybridRank } from "../src/retrieval.ts";

function makeRag(): Rag {
  return new Rag({ embedder: new LocalHashEmbedder(), chunkSize: 900, chunkOverlap: 150, topK: 5 });
}

test("heading-aware ingest prefixes chunks with their section trail", async () => {
  const rag = makeRag();
  await rag.ingest("plans.md", "# Plans\n\n## Pro\n$49 per month.\n\n## Team\n$199 for 20 seats.");
  const texts = rag.store.chunks.map((c) => c.text);
  assert.ok(texts.some((t) => t.startsWith("Plans > Pro")));
  assert.ok(texts.some((t) => t.startsWith("Plans > Team")));
});

test("hybrid rank explains itself with vector, bm25 and evidence scores", async () => {
  const rag = makeRag();
  await rag.ingest("refunds.md", "# Refunds\n\nAnnual subscribers can request a full refund within 30 days.");
  const hits = await rag.retrieve("how long do annual subscribers have to request a refund", 1);
  assert.equal(hits[0].chunk.source, "refunds.md");
  assert.ok(hits[0].score > 0 && hits[0].score <= 1);
  assert.ok(hits[0].evidence > 0.5);
});

test("unrelated questions fall below the relevance floor", async () => {
  const rag = makeRag();
  await rag.ingest("refunds.md", "# Refunds\n\nAnnual subscribers can request a full refund within 30 days.");
  const hits = await rag.retrieve("which cryptocurrencies do you accept", 3);
  assert.equal(hits.length, 0);
});

test("seedDemoCorpus loads the checked-in knowledge base once", async () => {
  const rag = makeRag();
  const first = await seedDemoCorpus(rag);
  assert.ok(first > 0);
  const second = await seedDemoCorpus(rag);
  assert.equal(second, 0, "seeding must not duplicate an existing index");
});

test("benchmark reports every metric on the full case set", async () => {
  const rag = makeRag();
  await seedDemoCorpus(rag);
  const report = await runEvaluation(rag, 5);
  assert.equal(report.cases, EVAL_CASES.length);
  assert.equal(report.results.length, EVAL_CASES.length);
  assert.ok(report.hitAtK >= 0.8, "hit@5 too low: " + report.hitAtK);
  assert.ok(report.mrr >= 0.8, "mrr too low: " + report.mrr);
  assert.ok(report.refusalAccuracy >= 0.5, "refusal too low: " + report.refusalAccuracy);
});

test("hybridRank returns nothing for an empty index", () => {
  assert.deepEqual(hybridRank([], [0.1, 0.2], "anything", 3), []);
});
