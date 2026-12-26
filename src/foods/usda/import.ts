import { readFileSync } from "node:fs";
import { inTransaction, type Db } from "@/db/client";
import { upsertBySourceRef } from "@/foods/repo";
import { USDA_CURATED_PATH, usdaCuratedFileSchema, type UsdaCuratedFile, type UsdaFood } from "./data";

export type UsdaImportSummary = { created: number; updated: number; total: number };

/** Lee y valida `data-src/usda/usda-curado.json`. Un archivo roto falla antes de escribir nada. */
export function readCuratedUsda(file: string = USDA_CURATED_PATH): UsdaCuratedFile {
  return usdaCuratedFileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

/**
 * Carga los alimentos como `usda`, verificados, con `source_ref` = fdcId (plan 10, ADR-0011). Idempotente: la segunda
 * corrida actualiza nombre y valores, y conserva lo del usuario (porción, uso, alias y porciones). Todo o nada.
 * No toca ARGENFOODS, Open Food Facts ni lo propio. Un alimento que sale del archivo no se borra de la base.
 */
export function importUsdaFoods(db: Db, foods: readonly UsdaFood[]): UsdaImportSummary {
  const summary: UsdaImportSummary = { created: 0, updated: 0, total: foods.length };
  inTransaction(db, () => {
    for (const food of foods) {
      const { created } = upsertBySourceRef(db, {
        source: "usda",
        sourceRef: String(food.fdcId),
        name: food.nombre,
        kcal: food.kcal,
        proteinG: food.proteinG,
        carbsG: food.carbsG,
        fatG: food.fatG,
        fiberG: food.fiberG,
        sodiumMg: food.sodiumMg,
        verified: true,
      });
      if (created) summary.created += 1;
      else summary.updated += 1;
    }
  });
  return summary;
}

export function importUsda(db: Db, file: string = USDA_CURATED_PATH): UsdaImportSummary {
  return importUsdaFoods(db, readCuratedUsda(file).alimentos);
}
