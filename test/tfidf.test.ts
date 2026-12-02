import test from "node:test";
import assert from "node:assert/strict";
import { TfidfIndex } from "../src/tfidf.ts";

const DOCS = [
  "Pro plan costs $49 per seat each month.",
  "Team plan includes 20 seats and a shared workspace.",
  "Enterprise includes a 99.9% uptime SLA and SSO.",
  "Refunds are available within 30 days of an annual purchase.",
];

test("tf-idf ranks the document that shares the rarest terms first", () => {
  const index = new TfidfIndex();
  index.fit(DOCS);
  const top = index.search("how much is the pro plan per seat", 3);
  assert.equal(top[0].index, 0);
  assert.ok(top[0].score > 0);
});

test("rare terms carry more weight than boilerplate", () => {
  const index = new TfidfIndex();
  index.fit(DOCS);
  const terms = index.topTerms("enterprise uptime sla plan", 4);
  const weight = (term: string): number => terms.find((row) => row.term === term)?.weight ?? 0;
  assert.ok(weight("sla") > 0);
  // "plan" appears in two documents, "sla" in one, so "sla" must outrank it.
  assert.ok(weight("sla") > weight("plan"));
});

test("scoreAll is aligned with fit order and bounded to 0..1", () => {
  const index = new TfidfIndex();
  index.fit(DOCS);
  const scores = index.scoreAll("30 days refund annual");
  assert.equal(scores.length, DOCS.length);
  assert.equal(scores[3], Math.max(...scores));
  for (const score of scores) assert.ok(score >= 0 && score <= 1.0000001);
});

test("an unfitted index scores zeros instead of throwing", () => {
  const index = new TfidfIndex();
  assert.deepEqual(index.scoreAll("anything"), []);
  assert.deepEqual(index.search("anything", 5), []);
});

test("minDf drops one-off terms from the vocabulary", () => {
  const loose = new TfidfIndex({ minDf: 1 });
  loose.fit(DOCS);
  const strict = new TfidfIndex({ minDf: 2 });
  strict.fit(DOCS);
  assert.ok(strict.vocabSize < loose.vocabSize, "minDf=2 must shrink the vocabulary");
});
