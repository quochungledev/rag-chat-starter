import test from "node:test";
import assert from "node:assert/strict";
import {
  contentTerms,
  followUpSupported,
  fuse,
  resolveFollowUp,
} from "../src/dialog.ts";

const HISTORY = [
  {
    question: "What uptime SLA does Enterprise include?",
    standalone: "What uptime SLA does Enterprise include?",
  },
];

test("the first turn is never rewritten", () => {
  const resolved = resolveFollowUp("What about Team?", []);
  assert.equal(resolved.rewritten, false);
  assert.equal(resolved.reason, "first turn");
  assert.equal(resolved.query, "What about Team?");
});

test("a follow-up cue is fused with the previous standalone query", () => {
  const resolved = resolveFollowUp("What about Team?", HISTORY);
  assert.equal(resolved.rewritten, true);
  assert.equal(resolved.reason, "follow-up cue");
  assert.match(resolved.query, /uptime SLA does Enterprise include/);
  assert.match(resolved.query, /What about Team\?/);
});

test("short fragments and pronoun questions are treated as follow-ups", () => {
  const short = resolveFollowUp("And monthly?", HISTORY);
  assert.equal(short.rewritten, true);
  assert.equal(short.reason, "follow-up cue");

  const bare = resolveFollowUp("monthly refunds", HISTORY);
  assert.equal(bare.rewritten, true);
  assert.equal(bare.reason, "short follow-up");

  const pronoun = resolveFollowUp("Does it include SSO?", HISTORY);
  assert.equal(pronoun.rewritten, true);
  assert.equal(pronoun.reason, "follow-up cue");
});

test("a long self-contained question changes topic instead of inheriting history", () => {
  const resolved = resolveFollowUp(
    "How much does the Pro plan cost for a team of twenty people?",
    HISTORY,
  );
  assert.equal(resolved.rewritten, false);
  assert.equal(resolved.reason, "standalone question");
});

test("yes/no questions that introduce their own subject stay standalone", () => {
  const phone = resolveFollowUp("Do you offer phone support?", HISTORY);
  assert.equal(phone.rewritten, false);
  assert.equal(phone.reason, "standalone yes/no question");

  const plugin = resolveFollowUp("Is there a WordPress plugin?", HISTORY);
  assert.equal(plugin.rewritten, false);
});

test("a follow-up made only of unseen terms is a topic change", () => {
  const vocabulary = new Set(["uptime", "sla", "enterprise", "team", "99", "9"]);
  const known = resolveFollowUp("What about Team?", HISTORY, vocabulary);
  assert.equal(known.rewritten, true);

  const unknown = resolveFollowUp("What about a mobile app?", HISTORY, vocabulary);
  assert.equal(unknown.rewritten, false);
  assert.equal(unknown.reason, "new topic (no known terms)");
});

test("fusion keeps the new turn and caps the merged query at 320 chars", () => {
  const previous = "How long ".repeat(60).trim();
  const merged = fuse(previous, "And monthly?");
  assert.ok(merged.length <= 320);
  assert.ok(merged.endsWith("And monthly?"));
});

test("content terms drop follow-up scaffolding", () => {
  assert.deepEqual(contentTerms("What about Team?"), ["team"]);
  assert.deepEqual(contentTerms("And more for annual plans?"), ["annual", "plan"]);
});

test("the new-turn evidence check requires one of the follow-up terms", () => {
  const refundChunks = ["Annual subscribers can request a refund within 30 days."];
  assert.equal(followUpSupported("And monthly?", refundChunks), false);
  assert.equal(
    followUpSupported("And monthly?", ["Monthly subscriptions are non-refundable."]),
    true,
  );
  assert.equal(followUpSupported("And more?", refundChunks), true);
});
