import { z } from "zod";

/** A lo sumo 15 ítems por texto (decisión 4). */
const MAX_ITEMS = 15;

/** Mismos topes que createFood y addEntry: lo que devuelve el modelo no puede romper la base. */
const per100g = z
  .object({
    kcal: z.number().min(0).max(900),
    proteina: z.number().min(0).max(100),
    carbohidratos: z.number().min(0).max(100),
    grasa: z.number().min(0).max(100),
  })
  .refine((v) => v.proteina + v.carbohidratos + v.grasa <= 101, "Proteína, carbohidratos y grasa suman más de 100 g");

/** Llamada 1 (spec 6.1): separar los ítems con cantidad, gramos y una estimación de respaldo. */
export const extractSchema = z.object({
  items: z
    .array(
      z.object({
        // trim antes de min(1): "   " no puede llegar a createFood como nombre.
        texto: z.string().trim().min(1).max(200),
        nombre: z.string().trim().min(1).max(80),
        cantidad: z.number().positive().max(1000),
        unidad: z.string().trim().min(1).max(30),
        gramos: z.number().positive().max(5000),
        estimacion_100g: per100g,
        confianza: z.enum(["alta", "media", "baja"]),
      }),
    )
    .min(1)
    .max(MAX_ITEMS),
});
export type Extraction = z.infer<typeof extractSchema>;

/** Llamada 2: para cada ítem, el id de un candidato o null. */
export const chooseSchema = z.object({
  elecciones: z
    .array(z.object({ item: z.number().int().min(0).max(MAX_ITEMS - 1), food_id: z.number().int().positive().nullable() }))
    .max(MAX_ITEMS),
});
export type Choice = z.infer<typeof chooseSchema>;

/**
 * Sugerencias (plan 6): de 2 a 3 opciones, cada una con 1 a 4 alimentos y sus gramos. Sin totales: los calcula el código.
 * Que cada id sea candidato y no se repita lo mira suggest.ts.
 */
export const suggestSchema = z.object({
  opciones: z
    .array(
      z.object({
        titulo: z.string().trim().min(1).max(60),
        items: z
          .array(z.object({ food_id: z.number().int().positive(), gramos: z.number().min(1).max(1000) }))
          .min(1)
          .max(4),
      }),
    )
    .min(2)
    .max(3),
});
export type Suggestion = z.infer<typeof suggestSchema>;

/** Resumen semanal (plan 6): un texto de hasta 700 letras. Que no invente cifras lo mira weekly-summary.ts. */
export const summarySchema = z.object({ texto: z.string().trim().min(1).max(700) });

/** Va en el prompt de sistema (decisión 3). Los topes que JSON Schema no expresa (la suma de macros) los vuelve a mirar zod. */
export const extractJsonSchema = z.toJSONSchema(extractSchema);
export const chooseJsonSchema = z.toJSONSchema(chooseSchema);
export const suggestJsonSchema = z.toJSONSchema(suggestSchema);
export const summaryJsonSchema = z.toJSONSchema(summarySchema);
