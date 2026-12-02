/**
 * HNSW (Hierarchical Navigable Small World) approximate nearest-neighbour index.
 *
 * Written from scratch, no dependencies, deterministic given a seed. The point
 * of shipping this instead of a library is that the trade-off curve is fully
 * inspectable: `M`, `efConstruction` and `efSearch` are the only knobs, and
 * `scripts/bench-scale.ts` measures recall@k and distance computations against
 * exact brute force for each of them.
 *
 * Similarity is cosine, since the app normalises embeddings before indexing.
 */
export interface HnswOptions {
  /** Neighbours per node on layers > 0. Level 0 keeps 2*M. */
  M?: number;
  /** Candidate list size while inserting. Higher = better graph, slower build. */
  efConstruction?: number;
  /** Seed for level assignment, so runs are reproducible. */
  seed?: number;
}

interface Node {
  level: number;
  links: number[][];
}

interface Scored {
  id: number;
  sim: number;
}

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

/** Insert into a descending-by-similarity array. */
function insertSorted(list: Scored[], item: Scored): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid].sim > item.sim) lo = mid + 1;
    else hi = mid;
  }
  list.splice(lo, 0, item);
}

export class HnswIndex {
  private readonly vectors: number[][] = [];
  private readonly norms: number[] = [];
  private readonly nodes: Node[] = [];
  private readonly M: number;
  private readonly M0: number;
  private readonly efConstruction: number;
  private readonly mL: number;
  private readonly rand: () => number;
  private entry = -1;
  private maxLevel = -1;

  /** Instrumentation: how many vector comparisons the index performed. */
  distanceComputations = 0;

  constructor(opts: HnswOptions = {}) {
    this.M = Math.max(4, opts.M ?? 16);
    this.M0 = this.M * 2;
    this.efConstruction = Math.max(this.M, opts.efConstruction ?? 100);
    this.mL = 1 / Math.log(this.M);
    this.rand = mulberry32(opts.seed ?? 42);
  }

  get size(): number {
    return this.vectors.length;
  }

  get levels(): number {
    return this.maxLevel + 1;
  }

  private similarity(a: number[], b: number[], normB: number): number {
    let dot = 0;
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i += 1) dot += a[i] * b[i];
    return dot / (normB || 1);
  }

  private simTo(query: number[], queryNorm: number, id: number): number {
    this.distanceComputations += 1;
    return this.similarity(query, this.vectors[id], this.norms[id] * queryNorm);
  }

  private randomLevel(): number {
    return Math.floor(-Math.log(1 - this.rand()) * this.mL);
  }

  /** Greedy descent of a single layer: repeatedly move to a better neighbour. */
  private greedyLayer(query: number[], queryNorm: number, entryId: number, level: number): number {
    let best = entryId;
    let bestSim = this.simTo(query, queryNorm, entryId);
    let improved = true;
    while (improved) {
      improved = false;
      const links = this.nodes[best].links[level] ?? [];
      for (const neighbour of links) {
        const sim = this.simTo(query, queryNorm, neighbour);
        if (sim > bestSim) {
          best = neighbour;
          bestSim = sim;
          improved = true;
        }
      }
    }
    return best;
  }

  /** Best-first beam search on one layer. Returns up to `ef` ids, best first. */
  private searchLayer(query: number[], queryNorm: number, entries: number[], ef: number, level: number): number[] {
    const visited = new Set<number>(entries);
    const candidates: Scored[] = [];
    const results: Scored[] = [];
    for (const id of entries) {
      const sim = this.simTo(query, queryNorm, id);
      const scored = { id, sim };
      insertSorted(candidates, scored);
      insertSorted(results, scored);
    }
    while (candidates.length > 0) {
      const current = candidates.shift()!;
      const worst = results[results.length - 1];
      if (results.length >= ef && current.sim < worst.sim) break;
      const links = this.nodes[current.id].links[level] ?? [];
      for (const neighbour of links) {
        if (visited.has(neighbour)) continue;
        visited.add(neighbour);
        const sim = this.simTo(query, queryNorm, neighbour);
        if (results.length < ef || sim > results[results.length - 1].sim) {
          insertSorted(candidates, { id: neighbour, sim });
          insertSorted(results, { id: neighbour, sim });
          if (results.length > ef) results.pop();
        }
      }
    }
    return results.map((row) => row.id);
  }

  /**
   * Neighbour selection, following Malkov & Yashunin's Algorithm 4 (the
   * "heuristic" variant). Picking the `cap` closest neighbours collapses the
   * graph on clustered data: every node inside a tight cluster prunes away the
   * few cross-cluster bridges, and search can only reach one cluster. The
   * heuristic keeps a candidate only when it is closer to the query than to any
   * already-selected neighbour, which preserves those bridges. Remaining slots
   * are filled from the pruned candidates so the degree stays at `cap`.
   */
  private selectNeighbours(query: number[], queryNorm: number, candidates: number[], cap: number): number[] {
    const unique = Array.from(new Set(candidates));
    const scored = unique
      .map((id) => ({ id, sim: this.simTo(query, queryNorm, id) }))
      .sort((a, b) => b.sim - a.sim || a.id - b.id);
    const selected: number[] = [];
    const pruned: number[] = [];
    for (const candidate of scored) {
      if (selected.length >= cap) break;
      let keep = true;
      for (const chosen of selected) {
        const between = this.similarity(
          this.vectors[candidate.id],
          this.vectors[chosen],
          this.norms[chosen] * this.norms[candidate.id],
        );
        if (between > candidate.sim) {
          keep = false;
          break;
        }
      }
      if (keep) selected.push(candidate.id);
      else pruned.push(candidate.id);
    }
    for (const id of pruned) {
      if (selected.length >= cap) break;
      selected.push(id);
    }
    return selected;
  }

  add(vector: number[]): number {
    const id = this.vectors.length;
    let norm = 0;
    for (const value of vector) norm += value * value;
    norm = Math.sqrt(norm) || 1;
    this.vectors.push(vector);
    this.norms.push(norm);

    const level = this.randomLevel();
    const node: Node = { level, links: Array.from({ length: level + 1 }, () => []) };
    this.nodes.push(node);

    if (this.entry === -1) {
      this.entry = id;
      this.maxLevel = level;
      return id;
    }

    const query = vector;
    const queryNorm = norm;
    let ep = this.entry;
    for (let layer = this.maxLevel; layer > level; layer -= 1) {
      ep = this.greedyLayer(query, queryNorm, ep, layer);
    }

    let entries = [ep];
    for (let layer = Math.min(level, this.maxLevel); layer >= 0; layer -= 1) {
      const candidates = this.searchLayer(query, queryNorm, entries, this.efConstruction, layer);
      const cap = layer === 0 ? this.M0 : this.M;
      const neighbours = this.selectNeighbours(query, queryNorm, candidates, cap);
      node.links[layer] = neighbours;
      for (const neighbour of neighbours) {
        const links = this.nodes[neighbour].links[layer];
        links.push(id);
        if (links.length > cap) {
          this.nodes[neighbour].links[layer] = this.selectNeighbours(
            this.vectors[neighbour],
            this.norms[neighbour],
            links,
            cap,
          );
        }
      }
      entries = candidates;
    }

    if (level > this.maxLevel) {
      this.maxLevel = level;
      this.entry = id;
    }
    return id;
  }

  build(vectors: number[][]): void {
    this.vectors.length = 0;
    this.norms.length = 0;
    this.nodes.length = 0;
    this.entry = -1;
    this.maxLevel = -1;
    this.distanceComputations = 0;
    for (const vector of vectors) this.add(vector);
  }

  /** Approximate k-NN. `ef` trades recall for latency (must be >= k). */
  search(queryVector: number[], k: number, ef = 64): Array<{ id: number; sim: number }> {
    if (this.entry === -1) return [];
    let queryNorm = 0;
    for (const value of queryVector) queryNorm += value * value;
    queryNorm = Math.sqrt(queryNorm) || 1;
    let ep = this.entry;
    for (let layer = this.maxLevel; layer > 0; layer -= 1) {
      ep = this.greedyLayer(queryVector, queryNorm, ep, layer);
    }
    const ids = this.searchLayer(queryVector, queryNorm, [ep], Math.max(ef, k), 0);
    return ids.slice(0, k).map((id) => ({
      id,
      sim: this.similarity(queryVector, this.vectors[id], this.norms[id] * queryNorm),
    }));
  }

  /** Structural stats, printed by the scaling benchmark. */
  stats(): { nodes: number; levels: number; avgDegree: number; maxDegree: number } {
    let edges = 0;
    let maxDegree = 0;
    for (const node of this.nodes) {
      const degree = node.links[0]?.length ?? 0;
      edges += degree;
      maxDegree = Math.max(maxDegree, degree);
    }
    return {
      nodes: this.nodes.length,
      levels: this.levels,
      avgDegree: Number((edges / Math.max(1, this.nodes.length)).toFixed(1)),
      maxDegree,
    };
  }
}
