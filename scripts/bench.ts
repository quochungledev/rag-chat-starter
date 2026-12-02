/**
 * Offline benchmark: builds the seeded Acme Cloud index with the dependency-free
 * embedder, scores the golden set, and prints the ablation table that ships in
 * the README. No network, no API key, deterministic output.
 *
 *   node scripts/bench.ts            # markdown table
 *   node scripts/bench.ts --json     # machine-readable
 */
import { LocalHashEmbedder } from "../src/embed.ts";
import { Rag } from "../src/rag.ts";
import { seedDemoCorpus } from "../src/seed.ts";
import { runAblation, runEvaluation } from "../src/evaluation.ts";
import { loadConfig } from "../src/config.ts";

const config = loadConfig({ EMBEDDER: "local" });
const rag = new Rag({
  embedder: new LocalHashEmbedder(),
  chunkSize: config.chunkSize,
  chunkOverlap: config.chunkOverlap,
  topK: config.topK,
});

const chunks = await seedDemoCorpus(rag, "knowledge");
const report = await runEvaluation(rag, 5);
const ablation = await runAblation(rag, 5);
const stats = rag.stats();

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ stats, chunks, report, ablation }, null, 2));
  process.exit(0);
}

const pct = (v: number): string => Math.round(v * 100) + "%";

console.log(`# Grounded benchmark`);
console.log(`\n${stats.docs} docs · ${chunks} chunks · embedder ${stats.embedder} · k=5\n`);
console.log("## Retrieval ablation\n");
console.log("`verbatim` = 20 golden questions · `paraphrase` = 16 customer-voice questions\n");
console.log("| Ranking system | verbatim hit@5 | verbatim MRR | verbatim cite@1 | paraphrase hit@5 | paraphrase MRR | paraphrase cite@1 |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const row of ablation) {
  console.log(
    `| ${row.label} — ${row.note} | ${pct(row.verbatim.hitAtK)} | ${row.verbatim.mrr.toFixed(2)} | ` +
      `${pct(row.verbatim.citationAt1)} | ${pct(row.paraphrase.hitAtK)} | ` +
      `${row.paraphrase.mrr.toFixed(2)} | ${pct(row.paraphrase.citationAt1)} |`,
  );
}
console.log("\n## Golden set\n");
console.log(
  `| cases | answerable | hit@5 | MRR | citation@1 | coverage | refusal | p50 | p95 |\n` +
    `| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n` +
    `| ${report.cases} | ${report.answerable} | ${pct(report.hitAtK)} | ${report.mrr.toFixed(2)} | ` +
    `${pct(report.citationPrecision)} | ${pct(report.answerCoverage)} | ${pct(report.refusalAccuracy)} | ` +
    `${report.p50Ms.toFixed(1)} ms | ${report.p95Ms.toFixed(1)} ms |`,
);
const failed = report.results.filter((row) => !row.passed);
if (failed.length > 0) {
  console.log("\nFailing cases (kept honest, not tuned away):\n");
  for (const row of failed) console.log(`- \`${row.id}\` — ${row.question}`);
}
