import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildCurated, formatCuratedFile, reviewMarkdown, reviewSample } from "@/foods/usda/build";
import {
  USDA_BATCHES_DIR,
  USDA_CANDIDATES_PATH,
  USDA_CURATED_PATH,
  USDA_SAMPLE_PATH,
  usdaBatchSchema,
  usdaCandidatesFileSchema,
  usdaCuratedFileSchema,
} from "@/foods/usda/data";
import { todayAR } from "@/lib/dates";

/**
 * Plan 10: junta los candidatos con las tandas traducidas y escribe `data-src/usda/usda-curado.json` y la muestra
 * para el usuario (`docs/datos/usda-muestra.md`). Si falta decidir algún candidato o hay nombres repetidos, no escribe.
 * Uso: npx tsx scripts/usda-build.ts
 */
const candidates = usdaCandidatesFileSchema.parse(JSON.parse(readFileSync(USDA_CANDIDATES_PATH, "utf8"))).candidatos;
const batchFiles = readdirSync(USDA_BATCHES_DIR).filter((f) => /^\d{3}\.json$/.test(f)).sort();
const decisions = batchFiles.flatMap((f) => {
  const parsed = usdaBatchSchema.safeParse(JSON.parse(readFileSync(path.join(USDA_BATCHES_DIR, f), "utf8")));
  if (!parsed.success) {
    console.error(`La tanda ${f} no valida:\n${parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n")}`);
    process.exit(1);
  }
  return parsed.data;
});

const { file, discarded, problems } = buildCurated(candidates, decisions);
console.log(`Candidatos: ${candidates.length}. Tandas: ${batchFiles.length}. Traducidos: ${file.alimentos.length}. Descartados: ${discarded.length}.`);
if (problems.length > 0) {
  console.error(`No se escribió nada:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}
usdaCuratedFileSchema.parse(file);
writeFileSync(USDA_CURATED_PATH, formatCuratedFile(file));

const categoryOf = new Map(candidates.map((c) => [c.fdcId, c.category]));
mkdirSync(path.dirname(USDA_SAMPLE_PATH), { recursive: true });
writeFileSync(USDA_SAMPLE_PATH, reviewMarkdown(file, reviewSample(file.alimentos, categoryOf), discarded, categoryOf, todayAR()));
console.log(`Escritos: ${path.relative(process.cwd(), USDA_CURATED_PATH)} y ${path.relative(process.cwd(), USDA_SAMPLE_PATH)}`);
