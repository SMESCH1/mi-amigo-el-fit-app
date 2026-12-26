import { z } from "zod";
import type { NewFood } from "@/foods/repo";
import { round1 } from "@/nutrition/macros";

/** Campos que se piden a OFF: el resto del producto no se usa. */
export const OFF_FIELDS = "code,product_name,product_name_es,brands,nutriments";
const OFF_PRODUCT_URL = "https://world.openfoodfacts.org/api/v2/product";
/** Sin datos personales (spec 5.2): OFF pide un contacto, pero el proyecto no manda datos a servicios externos. */
const USER_AGENT = "mi-amigo-el-fit/0.1 (uso personal)";
const TIMEOUT_MS = 6000;
const KJ_PER_KCAL = 4.184;

export type OffLookup = { found: true; raw: unknown } | { found: false };

/** Lo que haya del producto, para el formulario de alta. null si falta. */
export type OffPrefill = {
  name: string | null;
  brand: string | null;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
};

export type OffFood = NewFood & { source: "off"; sourceRef: string };

// OFF es una base colaborativa: cualquier campo puede faltar, venir como texto o venir mal.
// OFF a veces manda números como texto; cualquier otra cosa (booleanos, arrays, "0x5", vacíos) es un faltante.
const amount = z
  .preprocess((value) => {
    if (typeof value === "number") return value;
    if (typeof value === "string" && /^\s*\d+(\.\d+)?\s*$/.test(value)) return Number(value);
    return undefined;
  }, z.number().finite().nonnegative().max(100_000).optional())
  .catch(undefined);
const text = z.string().optional().catch(undefined);
const productSchema = z
  .object({
    product_name: text,
    product_name_es: text,
    brands: text,
    nutriments: z
      .object({
        "energy-kcal_100g": amount,
        energy_100g: amount,
        proteins_100g: amount,
        carbohydrates_100g: amount,
        fat_100g: amount,
        fiber_100g: amount,
        sodium_100g: amount,
      })
      .catch({}),
  })
  .catch({ nutriments: {} });

function clip(value: string | undefined, max: number): string | null {
  // Los caracteres de control se vuelven espacios (estos textos van a un prompt) y se recorta por puntos de código.
  const clean = value?.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
  return clean ? Array.from(clean).slice(0, max).join("") : null;
}

/** Mismos topes que createFood: si OFF trae algo fuera de rango, lo corrige el usuario con la etiqueta. */
function withinBounds(kcal: number, proteinG: number, carbsG: number, fatG: number): boolean {
  return kcal <= 900 && proteinG <= 100 && carbsG <= 100 && fatG <= 100 && proteinG + carbsG + fatG <= 101;
}

/** Producto de OFF (spec 5.2) → alimento listo para crear, o null si está incompleto; siempre con su prefill. */
export function mapOffProduct(raw: unknown, barcode: string): { food: OffFood | null; prefill: OffPrefill } {
  const product = productSchema.parse(raw ?? {});
  const n = product.nutriments;
  const energyKcal = n["energy-kcal_100g"] ?? (n.energy_100g !== undefined ? n.energy_100g / KJ_PER_KCAL : undefined);
  const prefill: OffPrefill = {
    name: clip(product.product_name_es, 80) ?? clip(product.product_name, 80),
    brand: clip(product.brands?.split(",")[0], 60),
    kcal: energyKcal !== undefined ? round1(energyKcal) : null,
    proteinG: n.proteins_100g ?? null,
    carbsG: n.carbohydrates_100g ?? null,
    fatG: n.fat_100g ?? null,
  };
  const { name, kcal, proteinG, carbsG, fatG } = prefill;
  if (name === null || kcal === null || proteinG === null || carbsG === null || fatG === null) return { food: null, prefill };
  if (!withinBounds(kcal, proteinG, carbsG, fatG)) return { food: null, prefill };
  return {
    food: {
      name,
      brand: prefill.brand,
      source: "off",
      sourceRef: barcode,
      kcal,
      proteinG,
      carbsG,
      fatG,
      fiberG: n.fiber_100g ?? null,
      sodiumMg: n.sodium_100g !== undefined ? round1(n.sodium_100g * 1000) : null,
    },
    prefill,
  };
}

/**
 * Busca un producto en OFF. "No encontrado" es una respuesta (se guarda en la cache); un error de red o
 * del servidor tira error (no se guarda: puede andar la próxima vez). `barcode` ya viene normalizado.
 */
export async function fetchOffProduct(barcode: string, fetchImpl: typeof fetch = fetch): Promise<OffLookup> {
  const res = await fetchImpl(`${OFF_PRODUCT_URL}/${encodeURIComponent(barcode)}.json?fields=${OFF_FIELDS}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (res.status === 404) return { found: false };
  if (!res.ok) throw new Error(`Open Food Facts respondió ${res.status}`);
  const body = (await res.json()) as { status?: unknown; product?: unknown };
  return body.status === 1 && body.product ? { found: true, raw: body.product } : { found: false };
}
