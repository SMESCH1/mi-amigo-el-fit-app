import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { curateUsda } from "@/foods/usda/curate";
import { USDA_CANDIDATES_PATH, USDA_SOURCE } from "@/foods/usda/data";
import { readSrLegacy } from "@/foods/usda/sr-legacy";

/**
 * Plan 10: arma los candidatos a traducir con el CSV del SR Legacy descomprimido.
 * Uso: npx tsx scripts/usda-candidates.ts <carpeta FoodData_Central_sr_legacy_food_csv_2018-04>
 */
const dir = process.argv[2];
if (!dir) {
  console.error("Uso: npx tsx scripts/usda-candidates.ts <carpeta del CSV del SR Legacy>");
  process.exit(1);
}

const read = (file: string) => readFileSync(path.join(dir, file), "utf8");
const { foods, skipped } = readSrLegacy({
  food: read("food.csv"),
  foodCategory: read("food_category.csv"),
  foodNutrient: read("food_nutrient.csv"),
});
const { kept, dropped } = curateUsda(foods);

mkdirSync(path.dirname(USDA_CANDIDATES_PATH), { recursive: true });
writeFileSync(
  USDA_CANDIDATES_PATH,
  `${JSON.stringify({ archivo: USDA_SOURCE.file, candidatos: kept }, null, 1)}\n`,
);

const count = <T>(items: readonly T[], key: (item: T) => string) => {
  const out = new Map<string, number>();
  for (const item of items) out.set(key(item), (out.get(key(item)) ?? 0) + 1);
  return [...out].sort((a, b) => b[1] - a[1]);
};
console.log(`SR Legacy: ${foods.length} alimentos (${skipped.length} sin los cuatro valores).`);
console.log(`Candidatos: ${kept.length}. Afuera: ${dropped.length}.`);
console.log("\nAfuera, por motivo:");
for (const [reason, n] of count(dropped, (d) => d.reason)) console.log(`  ${String(n).padStart(5)}  ${reason}`);
console.log("\nCandidatos, por categoría:");
for (const [category, n] of count(kept, (f) => f.category)) console.log(`  ${String(n).padStart(5)}  ${category}`);
console.log(`\nEscrito: ${path.relative(process.cwd(), USDA_CANDIDATES_PATH)}`);
