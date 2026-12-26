import { readFileSync } from "node:fs";
import path from "node:path";
import { USDA_BATCHES_DIR, USDA_CANDIDATES_PATH, usdaCandidatesFileSchema } from "@/foods/usda/data";

/**
 * Plan 10: muestra los candidatos de una tanda de traducción, una línea por alimento.
 * Uso: npx tsx scripts/usda-batch.ts <número de tanda, desde 1>
 */
const BATCH_SIZE = 250;

const n = Number(process.argv[2]);
const candidates = usdaCandidatesFileSchema.parse(JSON.parse(readFileSync(USDA_CANDIDATES_PATH, "utf8"))).candidatos;
const total = Math.ceil(candidates.length / BATCH_SIZE);
if (!Number.isInteger(n) || n < 1 || n > total) {
  console.error(`Uso: npx tsx scripts/usda-batch.ts <1 a ${total}>`);
  process.exit(1);
}
const batch = candidates.slice((n - 1) * BATCH_SIZE, n * BATCH_SIZE);
const file = path.join(USDA_BATCHES_DIR, `${String(n).padStart(3, "0")}.json`);
console.log(`Tanda ${n} de ${total}: ${batch.length} candidatos. Escribir ${path.relative(process.cwd(), file)}.`);
console.log("fdcId | categoría | inglés | kcal P C G por 100 g");
for (const c of batch) console.log(`${c.fdcId} | ${c.category} | ${c.en} | ${c.kcal} ${c.proteinG} ${c.carbsG} ${c.fatG}`);
