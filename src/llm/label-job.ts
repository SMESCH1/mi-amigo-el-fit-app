import { and, eq, inArray, lt } from "drizzle-orm";
import { z } from "zod";
import { inTransaction, type Db } from "@/db/client";
import { llmJobs, MEALS, type Meal } from "@/db/schema";
import { todayAR } from "@/lib/dates";
import { completeJob, type LlmJob } from "@/llm/jobs";
import { checkLabelPhoto, readLabelImage, removeLabelImage, removeStaleLabelImages, writeLabelImage } from "@/llm/label-images";
import {
  describeIssues, invalidAnswerNote, LABEL_SYSTEM, LABEL_USER, labelJsonSchema, LabelProblem, labelSchema, toLabelValues, type LabelValues,
} from "@/llm/label-reading";
import { InvalidLlmResponseError, type LlmProvider } from "@/llm/provider";

/**
 * llm_jobs.meal es NOT NULL y una foto no es de ninguna comida (decisión 5): va este valor fijo, que nadie lee
 * (Hoy solo muestra los parse_text). La comida a la que volver, si la hay, va en input_text.
 */
export const LABEL_JOB_MEAL: Meal = "colacion";
/** Una etiqueta que nadie tomó en una hora ya no la espera nadie (decisión 8). */
const LABEL_MAX_PENDING_MS = 60 * 60_000;
/** Gracia del barrido: la app escribe la foto dentro de su transacción, antes de confirmar el job (decisión 8). */
const STRAY_PHOTO_MS = 10 * 60_000;
/** last_error de una etiqueta pendiente cuando llega otra foto (createLabelJob). */
export const REPLACED_LABEL = "Reemplazada por otra foto";

/** De dónde vino la foto: el alta con código del escáner y la comida a la que volver. Va en input_text. */
export const labelContextSchema = z.object({
  codigo: z.string().regex(/^\d{8,14}$/).nullable(),
  fecha: z.iso.date().nullable(),
  comida: z.enum(MEALS).nullable(),
});
export type LabelContext = z.infer<typeof labelContextSchema>;

/** Claude respondió que en la foto no hay una tabla que leer (decisión 3): el job falla sin reintento ni aviso. */
export class UnreadableLabelError extends InvalidLlmResponseError {
  override name = "UnreadableLabelError";
}

/** La foto no está (se borró o nunca se escribió) o no es un JPEG: el job falla sin llamar a Claude. */
export class MissingLabelPhotoError extends Error {
  override name = "MissingLabelPhotoError";
}

/**
 * El worker se cortó (un deploy, SIGKILL) mientras leía la foto y el job volvió a la cola: no se vuelve a llamar a
 * Claude (decisión 7). El job falla sin avisar, como sin la foto.
 */
export class InterruptedLabelError extends Error {
  override name = "InterruptedLabelError";
}

/** input_text de un job label. Si algo no cumple, vacío: el alta anda igual, sin volver a la comida. */
export function parseLabelContext(text: string): LabelContext {
  try {
    const parsed = labelContextSchema.safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data;
  } catch {
    // input_text roto: vacío
  }
  return { codigo: null, fecha: null, comida: null };
}

/**
 * Foto de la etiqueta (decisiones 5 y 6): crea el job y escribe la foto en la misma transacción IMMEDIATE. El worker
 * ve el job recién cuando la foto ya está entera, y si la foto no se puede escribir, el job no queda.
 *
 * Una foto nueva reemplaza a la que todavía nadie tomó: esa falla y su foto se borra. Así hay como mucho una pendiente
 * y una en curso, aunque se saquen veinte fotos seguidas. Si la nueva no se puede escribir, el rollback deja la
 * anterior como estaba.
 */
export function createLabelJob(db: Db, dir: string, input: { image: Uint8Array; context: LabelContext; now?: Date }): LlmJob {
  const problem = checkLabelPhoto(input.image);
  if (problem) throw new Error(problem);
  const context = labelContextSchema.parse(input.context);
  const now = input.now ?? new Date();
  const at = now.toISOString();
  const { job, replaced } = inTransaction(db, () => {
    const replaced = db
      .update(llmJobs)
      .set({ status: "failed", lastError: REPLACED_LABEL, updatedAt: at })
      .where(and(eq(llmJobs.kind, "label"), eq(llmJobs.status, "pending")))
      .returning({ id: llmJobs.id })
      .all();
    const job = db
      .insert(llmJobs)
      .values({ kind: "label", inputText: JSON.stringify(context), date: todayAR(now), meal: LABEL_JOB_MEAL, createdAt: at, updatedAt: at, nextAttemptAt: at })
      .returning()
      .get();
    writeLabelImage(dir, job.id, input.image);
    return { job, replaced };
  });
  // Después del commit: con un rollback, la foto anterior todavía hace falta. removeLabelImage nunca tira.
  for (const { id } of replaced) removeLabelImage(dir, id);
  return job;
}

/** Solo un job label: con un id de otro kind, nada. */
export function findLabelJob(db: Db, id: number): LlmJob | undefined {
  return db.select().from(llmJobs).where(and(eq(llmJobs.id, id), eq(llmJobs.kind, "label"))).get();
}

/**
 * Una lectura de la foto con su validación. Como callValidated de src/llm/validated.ts, con la imagen: si la respuesta
 * no valida, o pasada a 100 g queda fuera de los topes, se reintenta una vez con el problema y la misma foto.
 * `legible: false` no se reintenta. La usan el worker y el canario.
 */
export async function readLabel(provider: LlmProvider, image: Uint8Array): Promise<LabelValues> {
  const request = {
    system: LABEL_SYSTEM,
    jsonSchema: labelJsonSchema,
    image: { mediaType: "image/jpeg" as const, base64: Buffer.from(image).toString("base64") },
  };
  let user = LABEL_USER;
  let outOfRange = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    const parsed = labelSchema.safeParse(await provider.complete({ ...request, user }));
    let note: string;
    if (!parsed.success) {
      note = invalidAnswerNote(describeIssues(parsed.error));
      outOfRange = false;
    } else if (parsed.data.legible === false) {
      throw new UnreadableLabelError("En la foto no se pudo leer una tabla nutricional");
    } else {
      const values = toLabelValues(parsed.data);
      if (!(values instanceof LabelProblem)) return values;
      note = values.retry;
      outOfRange = values.kind === "fuera-de-rango";
    }
    user = `${LABEL_USER}\n\n${note}`;
  }
  throw new InvalidLlmResponseError(outOfRange ? "Pasados a 100 g, los valores quedan fuera de rango" : "La respuesta del modelo no validó dos veces");
}

/**
 * Lee la foto de un job label y lo deja done con los valores por 100 g. La foto se borra siempre, salga bien o mal
 * (decisión 8); si el worker se corta antes del finally, la borra esta misma función cuando el job vuelve de la cola,
 * o el barrido. Los errores salen tal cual: el worker falla el job sin reintento (decisión 7).
 */
export async function processLabelJob(db: Db, job: LlmJob, provider: LlmProvider, dir: string): Promise<LabelValues> {
  try {
    // claimNextJob suma un intento y una etiqueta nunca se reprograma: attempts > 1 es un worker que se cortó leyéndola.
    if (job.attempts > 1) throw new InterruptedLabelError(`El job ${job.id} ya se empezó a leer y el worker se cortó: una sola pasada (decisión 7)`);
    const image = readLabelImage(dir, job.id);
    if (!image) throw new MissingLabelPhotoError(`No está la foto del job ${job.id}`);
    if (checkLabelPhoto(image)) throw new MissingLabelPhotoError(`La foto del job ${job.id} no es un JPEG válido`);
    const values = await readLabel(provider, image);
    // Si el job volvió a la cola y lo tomó otro, completeJob tira (lease) y no guarda nada.
    completeJob(db, job, values);
    return values;
  } finally {
    removeLabelImage(dir, job.id);
  }
}

/**
 * Barrido del worker (decisión 8), al arrancar y una vez por minuto:
 * - una etiqueta que nadie tomó en una hora falla: ya no la espera nadie y su foto no tiene por qué seguir;
 * - se borran las fotos de los jobs que ya no esperan (done, failed, descartados, los que requeueStaleJobs falla a las
 *   24 horas) y los restos de una escritura cortada, con 10 minutos de gracia.
 */
export function sweepLabels(db: Db, dir: string, now: Date = new Date()): { expired: number; removed: number } {
  const expired = db
    .update(llmJobs)
    .set({ status: "failed", lastError: "Nadie leyó la foto en una hora", updatedAt: now.toISOString() })
    .where(
      and(
        eq(llmJobs.kind, "label"),
        eq(llmJobs.status, "pending"),
        lt(llmJobs.createdAt, new Date(now.getTime() - LABEL_MAX_PENDING_MS).toISOString()),
      ),
    )
    .run().changes;
  const active = db
    .select({ id: llmJobs.id })
    .from(llmJobs)
    .where(and(eq(llmJobs.kind, "label"), inArray(llmJobs.status, ["pending", "running"])))
    .all();
  const removed = removeStaleLabelImages(dir, new Set(active.map((row) => row.id)), STRAY_PHOTO_MS, now);
  return { expired, removed };
}
