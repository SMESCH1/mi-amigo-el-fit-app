import { round1 } from "@/nutrition/macros";

/**
 * Lectura del SR Legacy de FoodData Central en CSV (`FoodData_Central_sr_legacy_food_csv_2018-04.zip`, plan 10).
 * Se usa una sola vez, para armar los candidatos: el CSV no entra al repo ni a la imagen.
 */

/** Ids de `nutrient.csv` (con su `nutrient_nbr` del SR entre paréntesis). */
export const USDA_NUTRIENT_IDS = {
  /** Energy, KCAL (208). */
  kcal: 1008,
  /** Protein, G (203). */
  proteinG: 1003,
  /** Total lipid (fat), G (204). */
  fatG: 1004,
  /** Carbohydrate, by difference, G (205): incluye la fibra. */
  carbsByDifferenceG: 1005,
  /** Fiber, total dietary, G (291). */
  fiberG: 1079,
  /** Sodium, Na, MG (307). */
  sodiumMg: 1093,
} as const;

/** Un alimento del SR Legacy con lo que usa la app, por 100 g. */
export type UsdaRawFood = {
  fdcId: number;
  /** `description` de `food.csv`, en inglés. */
  en: string;
  /** `description` de `food_category.csv`. */
  category: string;
  kcal: number;
  proteinG: number;
  /** Carbohidratos disponibles: por diferencia menos la fibra, como ARGENFOODS y el rótulo del MERCOSUR (ADR-0004). */
  carbsG: number;
  fatG: number;
  fiberG: number | null;
  sodiumMg: number | null;
};

/** CSV con comillas dobles (RFC 4180): comillas dobladas, comas y saltos de línea dentro de un campo. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Las filas como objetos, con los nombres de la primera fila. Falla si falta alguna columna pedida. */
function records(text: string, required: readonly string[], file: string): Record<string, string>[] {
  const [header, ...rows] = parseCsv(text);
  for (const column of required) {
    if (!header?.includes(column)) throw new Error(`USDA: a ${file} le falta la columna ${column}`);
  }
  return rows
    .filter((r) => r.length === header.length)
    .map((r) => Object.fromEntries(header.map((name, i) => [name, r[i]])));
}

const toNumber = (value: string | undefined) => {
  if (value === undefined || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export type SrLegacyCsv = { food: string; foodCategory: string; foodNutrient: string };

/**
 * Los alimentos del SR Legacy con kcal, proteína, grasa y carbohidratos. Los que no tienen alguno de los cuatro van a
 * `skipped` (en la versión 2018-04 no hay ninguno, pero el control queda).
 */
export function readSrLegacy(csv: SrLegacyCsv): { foods: UsdaRawFood[]; skipped: { fdcId: number; en: string }[] } {
  const categories = new Map(
    records(csv.foodCategory, ["id", "description"], "food_category.csv").map((r) => [r.id, r.description]),
  );
  const wanted = new Map<string, keyof typeof USDA_NUTRIENT_IDS>(
    Object.entries(USDA_NUTRIENT_IDS).map(([key, id]) => [String(id), key as keyof typeof USDA_NUTRIENT_IDS]),
  );
  const nutrients = new Map<string, Partial<Record<keyof typeof USDA_NUTRIENT_IDS, number>>>();
  for (const r of records(csv.foodNutrient, ["fdc_id", "nutrient_id", "amount"], "food_nutrient.csv")) {
    const key = wanted.get(r.nutrient_id);
    const amount = toNumber(r.amount);
    if (!key || amount === null) continue;
    const entry = nutrients.get(r.fdc_id) ?? {};
    entry[key] = amount;
    nutrients.set(r.fdc_id, entry);
  }

  const foods: UsdaRawFood[] = [];
  const skipped: { fdcId: number; en: string }[] = [];
  for (const r of records(csv.food, ["fdc_id", "description", "food_category_id"], "food.csv")) {
    const fdcId = Number(r.fdc_id);
    const n = nutrients.get(r.fdc_id) ?? {};
    if (n.kcal === undefined || n.proteinG === undefined || n.fatG === undefined || n.carbsByDifferenceG === undefined) {
      skipped.push({ fdcId, en: r.description });
      continue;
    }
    const fiber = n.fiberG ?? null;
    foods.push({
      fdcId,
      en: r.description,
      category: categories.get(r.food_category_id) ?? r.food_category_id,
      kcal: round1(n.kcal),
      proteinG: round1(n.proteinG),
      carbsG: round1(Math.max(0, n.carbsByDifferenceG - (fiber ?? 0))),
      fatG: round1(n.fatG),
      fiberG: fiber === null ? null : round1(fiber),
      sodiumMg: n.sodiumMg === undefined ? null : round1(n.sodiumMg),
    });
  }
  return { foods: foods.sort((a, b) => a.fdcId - b.fdcId), skipped };
}
