import test from "node:test";
import assert from "node:assert/strict";
import { planChunks, splitSections } from "../src/chunking.ts";

const DOC = `# Acme Cloud

## Plans

The Pro plan costs $49 per seat each month and includes priority support.
The Team plan includes 20 seats and shared billing.

## Security

Data at rest is encrypted with AES-256 and in transit with TLS 1.3.
`;

test("splitSections tracks the heading trail", () => {
  const sections = splitSections(DOC);
  assert.ok(sections.some((section) => section.path.join(" > ") === "Acme Cloud > Plans"));
  assert.ok(sections.some((section) => section.path.join(" > ") === "Acme Cloud > Security"));
});

test("heading strategy prefixes chunks with their section trail", () => {
  const parts = planChunks(DOC, { size: 200, overlap: 20, strategy: "heading" });
  assert.ok(parts.length > 0);
  assert.ok(parts.some((part) => part.startsWith("Acme Cloud > Plans")));
});

test("fixed strategy ignores headings and just windows the text", () => {
  const parts = planChunks(DOC, { size: 120, overlap: 10, strategy: "fixed" });
  assert.ok(parts.length > 1);
  assert.ok(parts.every((part) => !part.startsWith("Acme Cloud > ")));
});

test("sentence strategy keeps sentences intact", () => {
  const parts = planChunks(DOC, { size: 160, overlap: 1, strategy: "sentence" });
  assert.ok(parts.length > 1);
  for (const part of parts) {
    assert.match(part.trim(), /[.!?:]$|^The |^Data /);
  }
});

test("empty documents produce no chunks", () => {
  assert.deepEqual(planChunks("", { size: 100, overlap: 10 }), []);
});
