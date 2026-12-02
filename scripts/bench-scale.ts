/**
 * Scaling benchmark for the from-scratch HNSW index (`src/hnsw.ts`).
 *
 * The demo corpus is 61 chunks — small enough that an exact scan wins on every
 * axis. So this script answers the question a client actually asks: *does the
 * index still hold up when the corpus grows?* It builds a seeded synthetic
 * corpus at 500 / 2,000 / 8,000 vectors, then measures, against brute-force
 * cosine scan on the identical data:
 *
 *   - build time and graph shape (levels, average degree)
 *   - recall@10 (did the approximate search find the true top 10?)
 *   - distance computations per query (the cost that actually scales)
 *   - p50 query latency for both paths
 *
 * Everything is seeded, so the numbers are reproducible on CI.
 *
 *   node scripts/bench-scale.ts          # markdown table
 *   node scripts/bench-scale.ts --json
 */
import { HnswIndex } from "../src/hnsw.ts";

const DIM = 64;
const CLUSTERS = 24;
const SIZES = [500, 2000, 8000];
const QUERIES = 120;
const K = 10;
const M = 8;
const EF_CONSTRUCTION = 48;
const EF_SEARCH = 64;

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

/** Gaussian via Box–Muller, so cluster shape is realistic (not a cube). */
function gaussian(rand: () => number): number {
  const u = Math.max(1e-9, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function normalise(vector: number[]): number[] {
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  return vector.map((value) => value / norm);
}

interface Corpus {
  vectors: number[][];
  queries: number[][];
}

/**
 * Clustered synthetic embeddings: 24 topic centroids, each vector a centroid plus
 * 0.35σ noise. Uniform-random vectors would make *every* neighbour equidistant,
 * which flatters an approximate index — clustering is the adversarial case, and
 * it is exactly the case that broke the first version of the neighbour heuristic.
 */
function makeCorpus(size: number, seed: number): Corpus {
  const rand = mulberry32(seed);
  const centroids: number[][] = [];
  for (let c = 0; c < CLUSTERS; c += 1) {
    centroids.push(normalise(Array.from({ length: DIM }, () => gaussian(rand))));
  }
  const sample = (scale: number): number[] => {
    const centre = centroids[Math.floor(rand() * CLUSTERS)];
    return normalise(centre.map((value) => value + gaussian(rand) * scale));
  };
  return {
    vectors: Array.from({ length: size }, () => sample(0.35)),
    queries: Array.from({ length: QUERIES }, () => sample(0.35)),
  };
}

function bruteForce(vectors: number[][], query: number[], k: number): number[] {
  const scored = vectors.map((vector, id) => {
    let dot = 0;
    for (let i = 0; i < DIM; i += 1) dot += vector[i] * query[i];
    return { id, sim: dot };
  });
  scored.sort((a, b) => b.sim - a.sim || a.id - b.id);
  return scored.slice(0, k).map((row) => row.id);
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

const rows = [];
/** Recall/latency dial measured at the largest corpus, since that is where it matters. */
const dial: Array<{ ef: number; recallAt10: number; distancePerQuery: number; p50Ms: number }> = [];
for (const size of SIZES) {
  const corpus = makeCorpus(size, 1337 + size);

  const index = new HnswIndex({ M, efConstruction: EF_CONSTRUCTION, seed: 7 });
  const buildStart = performance.now();
  index.build(corpus.vectors);
  const buildMs = performance.now() - buildStart;

  let recall = 0;
  let distanceTotal = 0;
  const hnswLatencies: number[] = [];
  const bruteLatencies: number[] = [];

  const truth = corpus.queries.map((query) => new Set(bruteForce(corpus.vectors, query, K)));

  for (let q = 0; q < corpus.queries.length; q += 1) {
    const before = index.distanceComputations;
    const started = performance.now();
    const found = index.search(corpus.queries[q], K, EF_SEARCH);
    hnswLatencies.push(performance.now() - started);
    distanceTotal += index.distanceComputations - before;

    let overlap = 0;
    for (const row of found) if (truth[q].has(row.id)) overlap += 1;
    recall += overlap / K;

    const bruteStart = performance.now();
    bruteForce(corpus.vectors, corpus.queries[q], K);
    bruteLatencies.push(performance.now() - bruteStart);
  }

  rows.push({
    chunks: size,
    buildMs: Number(buildMs.toFixed(0)),
    levels: index.stats().levels,
    avgDegree: index.stats().avgDegree,
    recallAt10: Number((recall / corpus.queries.length).toFixed(3)),
    distancePerQuery: Math.round(distanceTotal / corpus.queries.length),
    exactDistancePerQuery: size,
    hnswP50Ms: Number(median(hnswLatencies).toFixed(3)),
    bruteP50Ms: Number(median(bruteLatencies).toFixed(3)),
  });

  if (size === Math.max(...SIZES)) {
    for (const ef of [16, 32, 64, 128, 256]) {
      let eRecall = 0;
      let eDistances = 0;
      const eLatencies: number[] = [];
      for (let q = 0; q < corpus.queries.length; q += 1) {
        const before = index.distanceComputations;
        const started = performance.now();
        const found = index.search(corpus.queries[q], K, ef);
        eLatencies.push(performance.now() - started);
        eDistances += index.distanceComputations - before;
        let overlap = 0;
        for (const row of found) if (truth[q].has(row.id)) overlap += 1;
        eRecall += overlap / K;
      }
      dial.push({
        ef,
        recallAt10: Number((eRecall / corpus.queries.length).toFixed(3)),
        distancePerQuery: Math.round(eDistances / corpus.queries.length),
        p50Ms: Number(median(eLatencies).toFixed(3)),
      });
    }
  }
}

if (process.argv.includes("--json")) {
  console.log(
    JSON.stringify({ dim: DIM, clusters: CLUSTERS, k: K, M, efConstruction: EF_CONSTRUCTION, efSearch: EF_SEARCH, rows, dial }, null, 2),
  );
  process.exit(0);
}

console.log(`# HNSW scaling (${DIM} dims · ${CLUSTERS} clusters · k=${K} · M=${M} · efC=${EF_CONSTRUCTION} · efSearch=${EF_SEARCH})\n`);
console.log("| vectors | build | levels | avg degree | recall@10 | distances/query | exact scan | p50 HNSW | p50 scan |");
console.log("| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const row of rows) {
  const saved = 100 - Math.round((row.distancePerQuery / row.exactDistancePerQuery) * 100);
  console.log(
    `| ${row.chunks.toLocaleString("en-US")} | ${row.buildMs} ms | ${row.levels} | ${row.avgDegree} | ` +
      `${(row.recallAt10 * 100).toFixed(1)}% | ${row.distancePerQuery} (−${saved}%) | ${row.exactDistancePerQuery} | ` +
      `${row.hnswP50Ms.toFixed(2)} ms | ${row.bruteP50Ms.toFixed(2)} ms |`,
  );
}
console.log(
  "\nHonest reading: below ~2k vectors a linear scan is faster in absolute terms — the graph" +
    " traversal has fixed overhead and the array is cache-friendly. What scales is the distance" +
    " count: the index touches a bounded number of vectors per query instead of the whole corpus," +
    " so the gap widens with N. This is also why the shipped demo keeps the exact store: with 61" +
    " chunks, exactness is free. The HNSW path is wired for the day the corpus is not.",
);

if (dial.length > 0) {
  console.log(`\n## Recall dial at ${Math.max(...SIZES).toLocaleString("en-US")} vectors\n`);
  console.log("`efSearch` is the only knob you turn at query time: it is the size of the beam the graph walks.\n");
  console.log("| efSearch | recall@10 | distances/query | ratio vs exact | p50 |");
  console.log("| ---: | ---: | ---: | ---: | ---: |");
  const largest = Math.max(...SIZES);
  for (const row of dial) {
    console.log(
      `| ${row.ef} | ${(row.recallAt10 * 100).toFixed(1)}% | ${row.distancePerQuery} | ` +
        `${((row.distancePerQuery / largest) * 100).toFixed(0)}% | ${row.p50Ms.toFixed(2)} ms |`,
    );
  }
}
