import { atwaterKcal, round1 } from "@/nutrition/macros";

/** Planillas de composición proximal. CarnesAG y PescadosAG (ácidos grasos) no se importan. */
export const ARGENFOODS_GROUPS = [
  "Cereales", "Vegetales", "Frutas", "Grasas", "Pescados", "Carnes", "Leche", "Huevo", "ProdAz", "Misc",
] as const;
export type ArgenfoodsGroup = (typeof ARGENFOODS_GROUPS)[number];

type MacroKey = "proteinG" | "carbsG" | "fatG";
const MACRO_KEYS: MacroKey[] = ["proteinG", "carbsG", "fatG"];
const ATWATER: Record<MacroKey, number> = { proteinG: 4, carbsG: 4, fatG: 9 };

export type ParsedFood = {
  sourceRef: string;
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number | null;
  sodiumMg: number | null;
  kcalComputed: boolean;
  /** Macros deducidos de las kcal porque faltaban en la planilla. */
  imputed: MacroKey[];
  /** Macros puestos en 0 porque faltaban en la planilla y no se pudieron deducir. */
  zeroed: MacroKey[];
};

export type SkippedRow = { sourceRef: string; name: string; reason: string };
export type ParseResult = { foods: ParsedFood[]; skipped: SkippedRow[] };

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value === "string") {
    const clean = value.trim().replace(",", ".");
    return /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : null;
  }
  return null;
}

function normalizeCode(value: unknown): string | null {
  return typeof value === "string" ? value.replace(/\s+/g, "").toUpperCase() : null;
}

export function parseArgenfoodsRows(rows: unknown[][], group: string): ParseResult {
  const codesIdx = rows.findIndex(
    (r) => Array.isArray(r) && r.some((c) => ["<PROTCNT>", "<FAT>"].includes(normalizeCode(c) ?? "")),
  );
  if (codesIdx < 1) throw new Error(`ARGENFOODS ${group}: no encontré la fila de códigos INFOODS`);

  const codes = rows[codesIdx].map(normalizeCode);
  const headers = rows[codesIdx - 1] ?? [];
  const col = (code: string) => codes.indexOf(`<${code}>`);
  const kcalCol = codes.findIndex(
    (c, i) => c === "<ENERC>" && String(headers[i] ?? "").toLowerCase().includes("kcal"),
  );
  if (kcalCol < 0) throw new Error(`ARGENFOODS ${group}: no encontré la columna de kcal`);

  const cols = {
    protein: col("PROTCNT"),
    fat: col("FAT"),
    carbsTotal: col("CHOCDF"),
    carbsAvailable: col("CHOAVLDF"),
    fiber: col("FIBTG"),
    sodium: col("NA"),
  };

  const present: Record<MacroKey, boolean> = {
    proteinG: cols.protein >= 0,
    carbsG: cols.carbsTotal >= 0 || cols.carbsAvailable >= 0,
    fatG: cols.fat >= 0,
  };

  const result: ParseResult = { foods: [], skipped: [] };
  const seen = new Set<string>();

  for (const row of rows.slice(codesIdx + 1)) {
    if (!Array.isArray(row)) continue;
    const rawId = row[0];
    const id = typeof rawId === "string" && /^\d+$/.test(rawId.trim()) ? Number(rawId.trim()) : rawId;
    if (typeof id !== "number") continue;

    const get = (i: number) => (i >= 0 ? toNumber(row[i]) : null);
    const baseName = String(row[1] ?? "").trim();
    const species = typeof row[2] === "string" ? row[2].trim() : "";
    const name = species ? `${baseName} (${species})` : baseName;
    const sourceRef = `${group}-${id}`;

    if (seen.has(sourceRef)) {
      result.skipped.push({ sourceRef, name, reason: "N° duplicado" });
      continue;
    }
    seen.add(sourceRef);

    if (!baseName) {
      result.skipped.push({ sourceRef, name, reason: "sin nombre" });
      continue;
    }

    const fiberG = get(cols.fiber);
    const carbsTotal = get(cols.carbsTotal);
    const carbs =
      get(cols.carbsAvailable) ??
      (carbsTotal === null ? null : fiberG === null ? carbsTotal : Math.max(0, carbsTotal - fiberG));
    const macros: Record<MacroKey, number | null> = {
      proteinG: get(cols.protein),
      carbsG: carbs,
      fatG: get(cols.fat),
    };
    let kcal = get(kcalCol);

    if (kcal === null && macros.proteinG === null) {
      result.skipped.push({ sourceRef, name, reason: "sin kcal ni proteína" });
      continue;
    }

    for (const k of MACRO_KEYS) if (!present[k]) macros[k] = 0;
    const missing = MACRO_KEYS.filter((k) => macros[k] === null);
    const imputed: MacroKey[] = [];
    const zeroed: MacroKey[] = [];
    let kcalComputed = false;

    if (kcal === null) {
      for (const k of missing) {
        macros[k] = 0;
        zeroed.push(k);
      }
      kcal = atwaterKcal({ proteinG: macros.proteinG ?? 0, carbsG: macros.carbsG ?? 0, fatG: macros.fatG ?? 0 });
      kcalComputed = true;
    } else if (missing.length === 1) {
      const key = missing[0];
      const known = MACRO_KEYS.filter((k) => k !== key).reduce((acc, k) => acc + (macros[k] ?? 0) * ATWATER[k], 0);
      const derived = (kcal - known) / ATWATER[key];
      const otherGrams = MACRO_KEYS.filter((k) => k !== key).reduce((acc, k) => acc + (macros[k] ?? 0), 0);
      macros[key] = round1(Math.min(Math.max(0, derived), Math.max(0, 100 - otherGrams)));
      imputed.push(key);
    } else {
      for (const k of missing) {
        macros[k] = 0;
        zeroed.push(k);
      }
    }

    result.foods.push({
      sourceRef,
      name,
      kcal: round1(kcal),
      proteinG: round1(macros.proteinG ?? 0),
      carbsG: round1(macros.carbsG ?? 0),
      fatG: round1(macros.fatG ?? 0),
      fiberG,
      sodiumMg: get(cols.sodium),
      kcalComputed,
      imputed,
      zeroed,
    });
  }

  return result;
}
