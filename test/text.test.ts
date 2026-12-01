import test from "node:test";
import assert from "node:assert/strict";
import { chunkText, tokenize, normalizeWhitespace, stableId } from "../src/text.ts";

test("chunkText splits long text into bounded chunks", () => {
  const para = "The quick brown fox jumps over the lazy dog. ".repeat(40);
  const chunks = chunkText(para, { size: 200, overlap: 50 });
  assert.ok(chunks.length >= 3, "expected several chunks, got " + chunks.length);
  for (const c of chunks) {
    assert.ok(c.length <= 260, "chunk too long: " + c.length);
    assert.ok(c.length > 0);
  }
});

test("chunkText returns nothing for blank input", () => {
  assert.deepEqual(chunkText("   \n\t ", { size: 100, overlap: 10 }), []);
});

test("normalizeWhitespace collapses runs", () => {
  assert.equal(normalizeWhitespace("a\r\n\n\n\n b\t\tc"), "a\n\n b c");
});

test("tokenize drops short tokens and lowercases", () => {
  assert.deepEqual(tokenize("Hi, a I am RAG!"), ["hi", "am", "rag"]);
});

test("stableId is deterministic and stable", () => {
  assert.equal(stableId("hello world"), stableId("hello world"));
  assert.notEqual(stableId("a"), stableId("b"));
});
