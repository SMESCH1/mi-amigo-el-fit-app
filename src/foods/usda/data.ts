import path from "node:path";
import { z } from "zod";
import { foldText } from "@/foods/text";

/** De dónde sale la base (verificado el 2026-11-13 en fdc.nal.usda.gov/download-datasets). */
export const USDA_SOURCE = {
  name: "USDA FoodData Central, SR Legacy",
  release: "2018-04",
  file: "FoodData_Central_sr_legacy_food_csv_2018-04.zip",
  url: "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip",
  license: "CC0 1.0 (dominio público)",
} as const;

/**
 * La cita que pide FoodData Central (fdc.nal.usda.gov/api-guide: "we request that users list FoodData Central as the
 * source"). Va al final de `import:usda` y en el archivo curado; Ajustes → Datos la muestra con el link.
 */
export const USDA_ATTRIBUTION =
  "U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, SR Legacy (2018). fdc.nal.usda.gov.";

const DIR = path.join(process.cwd(), "data-src", "usda");
/** Lo que deja `scripts/usda-candidates.ts`: los alimentos a traducir, en inglés. Se borra al terminar. */
export const USDA_CANDIDATES_PATH = path.join(DIR, "candidatos.json");
/** Las tandas de traducción (`001.json`, `002.json`…). Se borran al terminar. */
export const USDA_BATCHES_DIR = path.join(DIR, "tandas");
/** La base curada y traducida: lo único que lee `import:usda`. Es la fuente de verdad de los nombres. */
export const USDA_CURATED_PATH = path.join(DIR, "usda-curado.json");
/** La muestra para que el usuario revise la traducción. */
export const USDA_SAMPLE_PATH = path.join(process.cwd(), "docs", "datos", "usda-muestra.md");

const per100g = {
  kcal: z.number().min(0).max(900),
  proteinG: z.number().min(0).max(100),
  carbsG: z.number().min(0).max(100),
  fatG: z.number().min(0).max(100),
  fiberG: z.number().min(0).max(100).nullable(),
  sodiumMg: z.number().min(0).max(40000).nullable(),
};

const fdcId = z.number().int().positive();

/** Un nombre en castellano: con mayúscula inicial, en una línea y sin comillas ni signos de etiqueta. */
const spanishName = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .refine((name) => /^\p{Lu}/u.test(name), "El nombre empieza con mayúscula")
  .refine((name) => !/[\p{Cc}\p{Cf}"<>]/u.test(name), "El nombre no lleva comillas, <> ni caracteres de control");

export const usdaCandidateSchema = z.object({ fdcId, en: z.string().min(1), category: z.string().min(1), ...per100g }).strict();
export type UsdaCandidate = z.infer<typeof usdaCandidateSchema>;
export const usdaCandidatesFileSchema = z.object({ archivo: z.string(), candidatos: z.array(usdaCandidateSchema).min(1) });

/** Por qué se descarta un candidato al traducir. */
export const USDA_DISCARD_REASONS = ["marca", "plato", "no se consigue", "no se come acá", "duplicado", "otro"] as const;

/** Lo que decide quien traduce, por candidato: un nombre o un motivo para dejarlo afuera. */
export const usdaDecisionSchema = z.union([
  z.object({ fdcId, nombre: spanishName }).strict(),
  z.object({ fdcId, descartar: z.enum(USDA_DISCARD_REASONS) }).strict(),
]);
export type UsdaDecision = z.infer<typeof usdaDecisionSchema>;
export const usdaBatchSchema = z.array(usdaDecisionSchema).min(1);

export const usdaFoodSchema = z.object({ fdcId, nombre: spanishName, en: z.string().min(1), ...per100g }).strict();
export type UsdaFood = z.infer<typeof usdaFoodSchema>;

/** Para comparar nombres: sin mayúsculas ni tildes. "Palta, cruda" y "palta, crúda" son el mismo. */
export const nameKey = (name: string) => foldText(name.trim());

export const usdaCuratedFileSchema = z
  .object({
    fuente: z.string(),
    version: z.string(),
    archivo: z.string(),
    licencia: z.string(),
    atribucion: z.string(),
    alimentos: z.array(usdaFoodSchema).min(1),
  })
  .strict()
  .superRefine((data, ctx) => {
    const ids = new Set<number>();
    const names = new Set<string>();
    data.alimentos.forEach((food, i) => {
      if (ids.has(food.fdcId)) ctx.addIssue({ code: "custom", path: ["alimentos", i, "fdcId"], message: `fdcId repetido: ${food.fdcId}` });
      if (names.has(nameKey(food.nombre))) {
        ctx.addIssue({ code: "custom", path: ["alimentos", i, "nombre"], message: `Nombre repetido: ${food.nombre}` });
      }
      ids.add(food.fdcId);
      names.add(nameKey(food.nombre));
    });
  });
export type UsdaCuratedFile = z.infer<typeof usdaCuratedFileSchema>;
