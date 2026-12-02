/**
 * Regression gate for CI.
 *
 * A retrieval change that quietly costs two points of paraphrase recall is the
 * single easiest way to ship a worse assistant while every unit test stays
 * green — the tests check behaviour, not quality. This script pins the measured
 * baseline in `eval-baseline.json` and fails the build when a metric drops past
 * a tolerance that is wider than run-to-run noise but narrower than a real
 * regression.
 *
 *   node scripts/eval-gate.ts            # compare, exit 1 on regression
 *   node scripts/eval-gate.ts --write    # re-pin the baseline (intentional change)
 */
import { readFile, writeFile } from "node:fs/promises";
import { LocalHashEmbedder } from "../src/embed.ts";
import { Rag } from "../src/rag.ts";
import { seedDemoCorpus } from "../src/seed.ts";
import { runAblation, runEvaluation } from "../src/evaluation.ts";
import { loadConfig } from "../src/config.ts";

const BASELINE_FILE = new URL("../eval-baseline.json", import.meta.url);

interface Baseline {
  note: string;
  measuredWith: string;
  golden: { hitAtK: number; mrr: number; citationPrecision: number; answerCoverage: number; refusalAccuracy: number };
  paraphrase: { hitAtK: number; mrr: number; citationAt1: number };
}

interface Check {
  metric: string;
  baseline: number;
  current: number;
  tolerance: number;
  status: "ok" | "REGRESSION";
}

const config = loadConfig({ EMBEDDER: "local" });
const rag = new Rag({
  embedder: new LocalHashEmbedder(),
  chunkSize: config.chunkSize,
  chunkOverlap: config.chunkOverlap,
  topK: config.topK,
  strategy: config.chunkStrategy,
  vectorSignal: config.vectorSignal,
  rerank: config.rerank,
  rerankWeight: config.rerankWeight,
});
await seedDemoCorpus(rag, "knowledge");

const report = await runEvaluation(rag, 5);
const ablation = await runAblation(rag, 5);
const shipped = ablation.find((row) => row.id === "hybrid-rerank");
if (!shipped) throw new Error("ablation is missing the shipped profile (hybrid-rerank)");

const current: Baseline = {
  note: "Baseline pinned by scripts/eval-gate.ts",
  measuredWith: `chunkSize ${config.chunkSize} · overlap ${config.chunkOverlap} · heading · ${config.vectorSignal} · rerank ${config.rerank} (alpha ${config.rerankWeight})`,
  golden: {
    hitAtK: report.hitAtK,
    mrr: report.mrr,
    citationPrecision: report.citationPrecision,
    answerCoverage: report.answerCoverage,
    refusalAccuracy: report.refusalAccuracy,
  },
  paraphrase: {
    hitAtK: shipped.paraphrase.hitAtK,
    mrr: shipped.paraphrase.mrr,
    citationAt1: shipped.paraphrase.citationAt1,
  },
};

if (process.argv.includes("--write")) {
  await writeFile(BASELINE_FILE, JSON.stringify(current, null, 2) + "\n", "utf8");
  console.log(`baseline written: ${BASELINE_FILE.pathname}`);
  process.exit(0);
}

const baseline = JSON.parse(await readFile(BASELINE_FILE, "utf8")) as Baseline;

/**
 * Tolerances, in the same units as the metric:
 *  - exact for recall-style metrics (a lost case is a regression, period)
 *  - 0.01 for MRR (one case moving one rank in a 20-case suite is 0.025, so this
 *    still catches a real rank loss while ignoring ordering noise)
 *  - 0.05 for refusal, because 4 negative cases means one flip is 0.25
 */
const checks: Check[] = [
  { metric: "golden hit@5", baseline: baseline.golden.hitAtK, current: report.hitAtK, tolerance: 0 },
  { metric: "golden MRR", baseline: baseline.golden.mrr, current: report.mrr, tolerance: 0.01 },
  { metric: "golden citation@1", baseline: baseline.golden.citationPrecision, current: report.citationPrecision, tolerance: 0 },
  { metric: "golden coverage", baseline: baseline.golden.answerCoverage, current: report.answerCoverage, tolerance: 0 },
  {
    metric: "golden refusal",
    baseline: baseline.golden.refusalAccuracy,
    current: report.refusalAccuracy,
    tolerance: 0.05,
  },
  {
    metric: "paraphrase hit@5",
    baseline: baseline.paraphrase.hitAtK,
    current: shipped.paraphrase.hitAtK,
    tolerance: 0.02,
  },
  { metric: "paraphrase MRR", baseline: baseline.paraphrase.mrr, current: shipped.paraphrase.mrr, tolerance: 0.02 },
  {
    metric: "paraphrase top-1",
    baseline: baseline.paraphrase.citationAt1,
    current: shipped.paraphrase.citationAt1,
    tolerance: 0.02,
  },
].map((check) => ({
  ...check,
  status: check.current >= check.baseline - check.tolerance ? "ok" : "REGRESSION",
}));

const pct = (v: number): string => (v * 100).toFixed(1) + "%";
console.log("# Eval regression gate\n");
console.log(`baseline: ${baseline.measuredWith}\n`);
console.log("| metric | baseline | current | delta | tolerance | status |");
console.log("| --- | ---: | ---: | ---: | ---: | --- |");
for (const check of checks) {
  const delta = check.current - check.baseline;
  console.log(
    `| ${check.metric} | ${pct(check.baseline)} | ${pct(check.current)} | ` +
      `${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(1)} pp | ${(check.tolerance * 100).toFixed(0)} pp | ${check.status} |`,
  );
}

const failures = checks.filter((check) => check.status === "REGRESSION");
if (failures.length > 0) {
  console.error(`\n${failures.length} regression(s): ${failures.map((f) => f.metric).join(", ")}`);
  console.error("If the change is intentional, re-pin with: node scripts/eval-gate.ts --write");
  process.exit(1);
}
console.log("\nall metrics at or above baseline.");
