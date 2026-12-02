import test from "node:test";
import assert from "node:assert/strict";
import { composeExtractiveAnswer } from "../src/llm.ts";

const blocks = [
  {
    ref: "1",
    source: "sso.md",
    text: "Availability\nSAML 2.0 SSO is available on Team and Enterprise plans. Pro workspaces use email and password or Google sign-in.",
  },
  {
    ref: "2",
    source: "plans.md",
    text: "Enterprise custom pricing\nIncludes a dedicated Slack channel, a 99.9% monthly uptime SLA, audit logs and custom data retention.",
  },
];

test("extractive answer stays tight for a single-part question", () => {
  const answer = composeExtractiveAnswer(blocks, "Do Enterprise plans include SSO?");
  assert.match(answer, /^Availability: SAML 2\.0 SSO/);
  assert.doesNotMatch(answer, /99\.9%/);
});

test("extractive answer covers both clauses of a multi-part question", () => {
  const answer = composeExtractiveAnswer(
    blocks,
    "Do Enterprise plans include SSO, and what uptime SLA do they get?",
  );
  assert.match(answer, /SSO is available/);
  assert.match(answer, /99\.9% monthly uptime SLA/);
});

test("extractive answer is honest when there is no context", () => {
  const answer = composeExtractiveAnswer([], "Do you have a mobile app?");
  assert.match(answer, /could not find anything relevant/i);
});
