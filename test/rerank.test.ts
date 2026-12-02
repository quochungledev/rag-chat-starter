import test from "node:test";
import assert from "node:assert/strict";
import { rerankHits, rerankScore } from "../src/rerank.ts";
import type { SearchHit } from "../src/types.ts";

function hit(text: string, score: number, source = "doc.md"): SearchHit {
  return {
    chunk: { id: source + ":0", docId: source, source, index: 0, text, vector: [] },
    score,
    vectorScore: score,
    lexicalScore: score,
    coverage: score,
    phraseBoost: 0,
    titleBoost: 0,
    evidence: score,
  };
}

test("proximity rewards a passage where the query terms sit together", () => {
  const tight = rerankScore("how many seats in team", "Team plan > Limits\nTeam includes 20 seats per workspace.");
  const loose = rerankScore(
    "how many seats in team",
    "Seats are billed annually.\n" + "The team page lists members, roles, permissions and audit history. ".repeat(6),
  );
  assert.ok(tight.signals.proximity > loose.signals.proximity);
  assert.ok(tight.score > loose.score);
});

test("exact identifiers dominate fuzzy matches", () => {
  const query = "does the enterprise SLA guarantee 99.9% uptime";
  const exact = rerankScore(query, "Enterprise SLA\nWe guarantee 99.9% uptime.");
  const wrong = rerankScore(query, "Enterprise SLA\nWe guarantee 99.5% uptime.");
  assert.ok(exact.signals.identifiers > wrong.signals.identifiers);
  assert.equal(exact.signals.identifiers, 1);
  assert.equal(wrong.signals.identifiers, 0);
});

test("rerank promotes the chunk that actually answers the question", () => {
  const hits: SearchHit[] = [
    hit("Refunds\nAnnual plans can be refunded within 30 days of purchase.", 0.62),
    hit(
      "Billing\nInvoices are issued monthly. Payment methods include cards, wire transfer and purchase orders; taxes are applied by region.",
      0.66,
    ),
    hit("Security\nEncryption at rest uses AES-256.", 0.6),
  ];
  const ranked = rerankHits(hits, "how long do I have to request a refund on an annual plan", 1);
  assert.match(ranked[0].chunk.text, /30 days/);
  assert.ok(typeof ranked[0].rerankScore === "number");
});

test("rerank returns at most k hits and keeps first-stage information", () => {
  const hits = [hit("a", 0.9), hit("b", 0.8), hit("c", 0.7)];
  const ranked = rerankHits(hits, "a", 2);
  assert.equal(ranked.length, 2);
  for (const row of ranked) {
    assert.ok(row.vectorScore >= 0);
    assert.ok(row.rerankSignals && typeof row.rerankSignals.bigram === "number");
  }
});
