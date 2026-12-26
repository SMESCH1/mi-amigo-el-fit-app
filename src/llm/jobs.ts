import { and, asc, count, eq, inArray, lt, lte, max, ne, or, sql } from "drizzle-orm";
import { inTransaction, type Db } from "@/db/client";
import { llmJobs, type JobKind, type Meal } from "@/db/schema";
import { assertMeal } from "@/diary/entries";
import { assertDate } from "@/lib/dates";

export type LlmJob = typeof llmJobs.$inferSelect;
/**
 * Quién procesa un job: claimNextJob suma un intento, así que `attempts` sirve de token. Si el job volvió a la cola
 * y otro lo tomó (o lo tomó este mismo worker de nuevo), el lease viejo ya no vale.
 */
export type Lease = Pick<LlmJob, "id" | "attempts">;

export const MAX_TEXT_LENGTH = 300;
/**
 * Tope de textos esperando (pending o running). Uno por comida es lo normal; veinte es un envío que se repite o la
 * cola trabada, y cada uno es una llamada a Claude.
 */
export const MAX_OPEN_TEXTS = 20;
/** Spec 6.2: backoff de 1, 5 y 15 minutos y después cada hora, hasta 24 horas desde la creación. */
const BACKOFF_MINUTES = [1, 5, 15, 60];
const GIVE_UP_AFTER_MS = 24 * 60 * 60_000;
/**
 * Un mensaje del asistente de metas (plan 8) se reintenta solo durante su primera hora: a los 1, 5 y 15 minutos, cuatro
 * intentos. Después falla y queda "Probar de nuevo". Así una charla abandonada no sale a Claude horas después, con los
 * datos de ese momento, ni gasta llamadas sin un toque del usuario.
 */
export const GOALS_CHAT_GIVE_UP_AFTER_MS = 60 * 60_000;
const giveUpAfterMs = (kind: JobKind) => (kind === "goals_chat" ? GOALS_CHAT_GIVE_UP_AFTER_MS : GIVE_UP_AFTER_MS);
/** Un job en running hace más de esto quedó colgado (el worker se cayó a la mitad). */
const STALE_MINUTES = 10;
const MAX_ERROR_LENGTH = 500;

const iso = (date: Date) => date.toISOString();
const owned = (job: Lease) => and(eq(llmJobs.id, job.id), eq(llmJobs.status, "running"), eq(llmJobs.attempts, job.attempts));

/** Errores para la base y el log: una línea y acotados. Nunca llevan el token: lo saca el worker antes. */
function cleanError(error: string): string {
  return error.replace(/\s+/g, " ").trim().slice(0, MAX_ERROR_LENGTH);
}

export function createParseJob(db: Db, input: { text: string; date: string; meal: Meal; now?: Date }): LlmJob {
  const text = input.text.trim();
  if (!text) throw new Error("Escribí qué comiste");
  if (text.length > MAX_TEXT_LENGTH) throw new Error(`Hasta ${MAX_TEXT_LENGTH} letras`);
  assertDate(input.date);
  assertMeal(input.meal);
  const now = iso(input.now ?? new Date());
  // IMMEDIATE: contar y crear de una, así dos envíos a la vez no pasan juntos el tope.
  return inTransaction(db, () => {
    const open =
      db
        .select({ n: count() })
        .from(llmJobs)
        .where(and(eq(llmJobs.kind, "parse_text"), inArray(llmJobs.status, ["pending", "running"])))
        .get()?.n ?? 0;
    if (open >= MAX_OPEN_TEXTS) throw new Error("Hay muchos textos esperando. Probá en un rato.");
    return db
      .insert(llmJobs)
      .values({ kind: "parse_text", inputText: text, date: input.date, meal: input.meal, createdAt: now, updatedAt: now, nextAttemptAt: now })
      .returning()
      .get();
  });
}

/**
 * El más viejo en pending cuyo próximo intento ya llegó, pasado a running y con un intento más. Antes devuelve a la
 * cola los colgados hace más de 10 minutos. Una sola sentencia de escritura, en una transacción IMMEDIATE.
 */
export function claimNextJob(db: Db, now: Date = new Date()): LlmJob | undefined {
  return inTransaction(db, () => {
    requeueStaleJobs(db, now);
    const next = db
      .select({ id: llmJobs.id })
      .from(llmJobs)
      .where(and(eq(llmJobs.status, "pending"), lte(llmJobs.nextAttemptAt, iso(now))))
      .orderBy(asc(llmJobs.createdAt), asc(llmJobs.id))
      .limit(1);
    return db
      .update(llmJobs)
      .set({ status: "running", attempts: sql`${llmJobs.attempts} + 1`, updatedAt: iso(now) })
      .where(inArray(llmJobs.id, next))
      .returning()
      .get();
  });
}

export function nextAttemptAt(attempts: number, now: Date): string {
  const minutes = BACKOFF_MINUTES[Math.min(Math.max(attempts, 1), BACKOFF_MINUTES.length) - 1];
  return iso(new Date(now.getTime() + minutes * 60_000));
}

/**
 * Error transitorio: vuelve a pending con backoff, o falla si el próximo intento pasaría las 24 horas (una hora en el
 * asistente de metas). Solo si el job sigue siendo de quien lo tomó: uno tardío no revive un job que ya terminó o que
 * tomó otro.
 */
export function scheduleRetry(
  db: Db, job: Lease & Pick<LlmJob, "kind" | "createdAt">, error: string, now: Date = new Date(),
): "pending" | "failed" {
  const next = nextAttemptAt(job.attempts, now);
  if (Date.parse(next) - Date.parse(job.createdAt) > giveUpAfterMs(job.kind)) {
    failOwnedJob(db, job, error, now);
    return "failed";
  }
  db.update(llmJobs)
    .set({ status: "pending", nextAttemptAt: next, lastError: cleanError(error), updatedAt: iso(now) })
    .where(owned(job))
    .run();
  return "pending";
}

/** Falla un job sin mirar quién lo tiene. El worker usa failOwnedJob; esta queda para preparar casos en los tests. */
export function failJob(db: Db, id: number, error: string, now: Date = new Date()): void {
  db.update(llmJobs).set({ status: "failed", lastError: cleanError(error), updatedAt: iso(now) }).where(eq(llmJobs.id, id)).run();
}

/** Falla el job solo si sigue siendo de quien lo tomó. Devuelve si lo cambió. */
export function failOwnedJob(db: Db, job: Lease, error: string, now: Date = new Date()): boolean {
  return db.update(llmJobs).set({ status: "failed", lastError: cleanError(error), updatedAt: iso(now) }).where(owned(job)).run().changes > 0;
}

/**
 * Marca el job done. Si ya no es de quien lo procesa, tira: corre dentro de la transacción de processParseJob,
 * así que también se revierten las entradas.
 */
export function completeJob(db: Db, job: Lease, result: unknown, now: Date = new Date()): void {
  const { changes } = db
    .update(llmJobs)
    .set({ status: "done", resultJson: JSON.stringify(result), lastError: null, updatedAt: iso(now) })
    .where(owned(job))
    .run();
  if (changes === 0) throw new Error(`El job ${job.id} ya no es de este worker`);
}

/** Borra el job solo si sigue siendo de quien lo tomó. Lo usa el worker con una sugerencia de un día que ya pasó (plan 6). */
export function deleteOwnedJob(db: Db, job: Lease): boolean {
  return db.delete(llmJobs).where(owned(job)).run().changes > 0;
}

/**
 * Los running colgados vuelven a pending: los de hace más de `staleMinutes` (con 0, todos). Los creados hace más
 * de 24 horas fallan, y los del asistente de metas, a la hora. Con un solo worker, al arrancar ninguno está en curso:
 * el worker llama con 0. Devuelve cuántos volvieron a la cola.
 */
export function requeueStaleJobs(db: Db, now: Date = new Date(), staleMinutes = STALE_MINUTES): number {
  const stale = and(
    eq(llmJobs.status, "running"),
    staleMinutes > 0 ? lt(llmJobs.updatedAt, iso(new Date(now.getTime() - staleMinutes * 60_000))) : undefined,
  );
  const createdBefore = (ms: number) => lt(llmJobs.createdAt, iso(new Date(now.getTime() - ms)));
  return inTransaction(db, () => {
    db.update(llmJobs)
      .set({ status: "failed", lastError: "El worker se cortó y pasaron 24 horas", updatedAt: iso(now) })
      .where(and(stale, createdBefore(GIVE_UP_AFTER_MS)))
      .run();
    db.update(llmJobs)
      .set({ status: "failed", lastError: "El worker se cortó y pasó una hora", updatedAt: iso(now) })
      .where(and(stale, eq(llmJobs.kind, "goals_chat"), createdBefore(GOALS_CHAT_GIVE_UP_AFTER_MS)))
      .run();
    return db
      .update(llmJobs)
      .set({ status: "pending", nextAttemptAt: iso(now), updatedAt: iso(now) })
      .where(stale)
      .run().changes;
  });
}

/**
 * "Reintentar" de un job fallado: vuelve a la cola como nuevo, con 24 horas por delante. Una etiqueta no: su foto se
 * borró al procesarla (plan 7).
 */
export function retryJob(db: Db, id: number, now: Date = new Date()): boolean {
  return (
    db
      .update(llmJobs)
      .set({ status: "pending", attempts: 0, lastError: null, createdAt: iso(now), nextAttemptAt: iso(now), updatedAt: iso(now) })
      .where(and(eq(llmJobs.id, id), eq(llmJobs.status, "failed"), ne(llmJobs.kind, "label")))
      .run().changes > 0
  );
}

/**
 * Un running sin novedades hace más de esto quedó huérfano: un job tarda a lo sumo unos 10 minutos (cuatro
 * llamadas). Pasa si el worker no vuelve a arrancar después de un deploy o una caída.
 */
export const ORPHANED_RUNNING_MS = 15 * 60_000;

export function isOrphanedRunning(job: Pick<LlmJob, "status" | "updatedAt">, now: Date = new Date()): boolean {
  return job.status === "running" && now.getTime() - Date.parse(job.updatedAt) > ORPHANED_RUNNING_MS;
}

/**
 * Un job fallado, pendiente (esperando un reintento) o huérfano en running. Nunca uno que corre de verdad, y los
 * done ya son entradas. Si el worker seguía vivo con un huérfano, completeJob tira por el lease y no carga nada.
 * `kinds` limita los tipos que se pueden borrar: sin él, cualquiera. Con un id armado a mano, la acción de Hoy podría
 * borrar el weekly_summary pendiente y esa semana no se generaría más.
 */
export function discardJob(db: Db, id: number, now: Date = new Date(), kinds?: readonly JobKind[]): boolean {
  const orphaned = and(eq(llmJobs.status, "running"), lt(llmJobs.updatedAt, iso(new Date(now.getTime() - ORPHANED_RUNNING_MS))));
  return (
    db
      .delete(llmJobs)
      .where(
        and(
          eq(llmJobs.id, id),
          kinds ? inArray(llmJobs.kind, [...kinds]) : undefined,
          or(inArray(llmJobs.status, ["failed", "pending"]), orphaned),
        ),
      )
      .run().changes > 0
  );
}

/**
 * Jobs que se ven en Hoy: los textos que esperan, el que corre y los fallados. Los done ya son entradas.
 * Las sugerencias y los resúmenes (plan 6) no son renglones de una comida: van por su lado. Las etiquetas (plan 7)
 * se ven en su alta.
 */
export function listOpenJobs(db: Db, date: string): LlmJob[] {
  assertDate(date);
  return db
    .select()
    .from(llmJobs)
    .where(and(eq(llmJobs.kind, "parse_text"), eq(llmJobs.date, date), inArray(llmJobs.status, ["pending", "running", "failed"])))
    .orderBy(asc(llmJobs.createdAt), asc(llmJobs.id))
    .all();
}

export type WorkerSummary = { lastDoneAt: string | null; failed: number; open: number };

/** El estado de los textos para Ajustes ("Texto libre"). Las sugerencias, los resúmenes y las etiquetas no cuentan. */
export function workerSummary(db: Db): WorkerSummary {
  const text = eq(llmJobs.kind, "parse_text");
  const lastDoneAt = db.select({ at: max(llmJobs.updatedAt) }).from(llmJobs).where(and(text, eq(llmJobs.status, "done"))).get()?.at ?? null;
  const failed = db.select({ n: count() }).from(llmJobs).where(and(text, eq(llmJobs.status, "failed"))).get()?.n ?? 0;
  const open = db.select({ n: count() }).from(llmJobs).where(and(text, inArray(llmJobs.status, ["pending", "running"]))).get()?.n ?? 0;
  return { lastDoneAt, failed, open };
}
