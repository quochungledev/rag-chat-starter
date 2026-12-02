import test from "node:test";
import assert from "node:assert/strict";
import { HnswIndex } from "../src/hnsw.ts";
import { cosine } from "../src/store.ts";

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Clustered synthetic vectors: 8 centres plus noise, L2-normalised. */
function corpus(count: number, dim: number, seed = 7): number[][] {
  const rand = mulberry32(seed);
  const centres = Array.from({ length: 8 }, () =>
    Array.from({ length: dim }, () => rand() * 2 - 1),
  );
  return Array.from({ length: count }, (_, index) => {
    const centre = centres[index % centres.length];
    const vector = centre.map((value) => value + (rand() - 0.5) * 0.6);
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
    return vector.map((value) => value / norm);
  });
}

function bruteForce(vectors: number[][], query: number[], k: number): number[] {
  return vectors
    .map((vector, index) => ({ index, sim: cosine(query, vector) }))
    .sort((a, b) => b.sim - a.sim || a.index - b.index)
    .slice(0, k)
    .map((row) => row.index);
}

function recall(truth: number[], found: number[]): number {
  const set = new Set(found);
  return truth.filter((id) => set.has(id)).length / truth.length;
}

test("hnsw finds a node's own vector exactly", () => {
  const vectors = corpus(200, 32);
  const index = new HnswIndex({ M: 12, efConstruction: 60 });
  index.build(vectors);
  for (const probe of [0, 37, 120, 199]) {
    const hits = index.search(vectors[probe], 1, 32);
    assert.equal(hits[0].id, probe);
  }
});

test("hnsw reaches high recall against exact search", () => {
  const vectors = corpus(300, 24);
  const index = new HnswIndex({ M: 12, efConstruction: 80, seed: 11 });
  index.build(vectors);
  let total = 0;
  const queries = 40;
  for (let q = 0; q < queries; q += 1) {
    const probe = corpus(1, 24, 1000 + q)[0];
    total += recall(bruteForce(vectors, probe, 10), index.search(probe, 10, 64).map((h) => h.id));
  }
  const mean = total / queries;
  assert.ok(mean >= 0.85, "recall@10 should be at least 0.85, got " + mean.toFixed(3));
});

test("a larger ef never reduces recall", () => {
  const vectors = corpus(400, 24);
  const index = new HnswIndex({ M: 10, efConstruction: 60, seed: 5 });
  index.build(vectors);
  const probe = corpus(1, 24, 999)[0];
  const truth = bruteForce(vectors, probe, 10);
  const low = recall(truth, index.search(probe, 10, 10).map((h) => h.id));
  const high = recall(truth, index.search(probe, 10, 120).map((h) => h.id));
  assert.ok(high >= low, `ef=120 (${high}) should not trail ef=10 (${low})`);
});

test("hnsw reports graph stats and counts distance work", () => {
  const index = new HnswIndex({ M: 8, efConstruction: 40 });
  index.build(corpus(120, 16));
  const stats = index.stats();
  assert.equal(stats.nodes, 120);
  assert.ok(stats.levels >= 1);
  assert.ok(stats.avgDegree > 0);
  assert.ok(index.distanceComputations > 0);
  assert.deepEqual(new HnswIndex().search([1, 0], 3), []);
});
