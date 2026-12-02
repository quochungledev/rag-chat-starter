import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Rag } from "./rag.ts";

/** Load the checked-in Acme Cloud support corpus into an empty index. */
export async function seedDemoCorpus(rag: Rag, dir = "knowledge"): Promise<number> {
  if (rag.store.size > 0) return 0;
  let total = 0;
  try {
    const files = (await readdir(dir)).filter((file) => file.endsWith(".md")).sort();
    for (const file of files) {
      const text = await readFile(join(dir, file), "utf8");
      total += await rag.ingest(file, text);
    }
  } catch {
    /* knowledge folder is optional */
  }
  return total;
}
