import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { llmJobs } from "@/db/schema";

/** Lo que leyó Claude para una entrada (plan 9): el pedazo del texto y el nombre con el que se buscó el alimento. */
export const entryReadingSchema = z.object({
  entryId: z.number().int().positive(),
  texto: z.string(),
  nombre: z.string(),
});
export type EntryReading = z.infer<typeof entryReadingSchema>;

/** Lo que guarda el worker en result_json de un texto. `items` es del plan 9: los jobs de antes no lo tienen. */
export const parseTextResultSchema = z.object({
  entries: z.number().int().min(0),
  newFoods: z.number().int().min(0),
  items: z.array(entryReadingSchema).optional(),
});
export type ParseTextResult = z.infer<typeof parseTextResultSchema>;

/** El result_json de un texto, o null si falta o no valida. */
export function parseTextResult(json: string | null): ParseTextResult | null {
  if (!json) return null;
  try {
    const parsed = parseTextResultSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Lo que leyó Claude para esa entrada: el pedazo del texto y el nombre. null si la entrada no salió de un texto libre,
 * si el job se borró o si es de antes del plan 9.
 */
export function entryReading(db: Db, entry: { id: number; llmJobId: number | null }): Omit<EntryReading, "entryId"> | null {
  if (entry.llmJobId === null) return null;
  const job = db
    .select({ kind: llmJobs.kind, resultJson: llmJobs.resultJson })
    .from(llmJobs)
    .where(eq(llmJobs.id, entry.llmJobId))
    .get();
  if (job?.kind !== "parse_text") return null;
  const item = parseTextResult(job.resultJson)?.items?.find((i) => i.entryId === entry.id);
  return item ? { texto: item.texto, nombre: item.nombre } : null;
}
