import test from "node:test";
import assert from "node:assert/strict";
import { VectorStore, cosine } from "../src/store.ts";
import type { Chunk } from "../src/types.ts";

function chunk(id: string, vector: number[]): Chunk {
  return { id, docId: id, source: id, index: 0, text: id, vector };
}

test("cosine of identical vectors is 1", () => {
  assert.equal(cosine([1, 2, 3], [1, 2, 3]), 1);
});

test("cosine of orthogonal vectors is 0", () => {
  assert.equal(cosine([1, 0], [0, 1]), 0);
});

test("search ranks the closest vector first", () => {
  const store = new VectorStore();
  store.add([
    chunk("a", [1, 0, 0]),
    chunk("b", [0.9, 0.1, 0]),
    chunk("c", [0, 1, 0]),
  ]);
  const hits = store.search([1, 0, 0], 2);
  assert.equal(hits[0].chunk.id, "a");
  assert.equal(hits.length, 2);
  assert.ok(hits[0].score >= hits[1].score);
});

test("clear empties the index", () => {
  const store = new VectorStore();
  store.add([chunk("a", [1])]);
  store.clear();
  assert.equal(store.size, 0);
});
