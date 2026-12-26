import { desc, eq } from "drizzle-orm";
import { inTransaction, type Db } from "@/db/client";
import { llmJobs, type Meal } from "@/db/schema";
import { completeJob, type LlmJob } from "@/llm/jobs";
import { buildSummaryMessage, SUMMARY_SYSTEM } from "@/llm/prompts";
import { InvalidLlmResponseError, type LlmProvider } from "@/llm/provider";
import { summaryJsonSchema, summarySchema } from "@/llm/schemas";
import { callValidated } from "@/llm/validated";
import { assertMonday, hasWeeklySummary, loadWeekData, saveWeeklySummary, weeklyStats, type WeeklyStats } from "@/summary/weekly-stats";

/**
 * llm_jobs.meal es NOT NULL desde el plan 1 y el resumen no es de ninguna comida: va este valor fijo, que nadie lee.
 * La semana va en `date`, que es su lunes.
 */
export const WEEKLY_SUMMARY_MEAL: Meal = "desayuno";

/** El job del resumen de una semana. Que se cree una sola vez lo asegura el scheduler (resumen:<lunes>). */
export function createWeeklySummaryJob(db: Db, weekStart: string, now: Date = new Date()): LlmJob {
  assertMonday(weekStart);
  const at = now.toISOString();
  return db
    .insert(llmJobs)
    .values({ kind: "weekly_summary", inputText: "", date: weekStart, meal: WEEKLY_SUMMARY_MEAL, createdAt: at, updatedAt: at, nextAttemptAt: at })
    .returning()
    .get();
}

/** Un número con separadores: "1.950", "82,5", "1.950,5" o "82.5". */
const NUMBER = /\d+(?:[.,]\d+)*/g;

/** es-AR: punto de miles y coma decimal. Un punto seguido de un número que no es de a tres cifras es decimal ("82.5"). */
export function parseNumber(raw: string): number {
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) return Number(raw.replace(/\./g, "").replace(",", "."));
  return Number(raw.replace(",", "."));
}

export function numbersIn(text: string): number[] {
  return (text.match(NUMBER) ?? []).map(parseNumber);
}

/** Las cifras del texto que no están en el mensaje. "Sin inventar cifras" lo controla el código, no el prompt. */
export function inventedNumbers(text: string, message: string): number[] {
  const allowed = numbersIn(message);
  return numbersIn(text).filter((n) => !allowed.some((a) => Math.abs(a - n) < 0.05));
}

/** Cifras en palabras: inventedNumbers no las ve, así que se piden con dígitos. "uno" y "una" quedan afuera (son artículos). */
const NUMBER_WORDS = /\b(cero|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|mitad|doble|triple)\b/i;

/** Qué tiene de malo el texto del resumen, o null si pasa: cifras en palabras o que no están en el mensaje. */
export function summaryTextProblem(text: string, message: string): string | null {
  if (NUMBER_WORDS.test(text)) return "escribí las cifras con dígitos";
  const invented = inventedNumbers(text, message);
  return invented.length > 0 ? `estas cifras no están en los números: ${invented.join(", ")}` : null;
}

/** calledClaude: si hubo una llamada que terminó (aunque no validara). El worker solo sale de failing con una. */
export type SummaryOutcome = { stats: WeeklyStats; withText: boolean; textProblem: string | null; calledClaude: boolean };

/**
 * El resumen de una semana (plan 6). Los números son del código. Con días registrados, Claude redacta el texto; si su
 * respuesta no valida dos veces, el resumen se guarda igual, sin texto. Cualquier otro error sale (el worker decide).
 * Guardar el resumen y completar el job van en la misma transacción.
 */
export async function processWeeklySummaryJob(db: Db, job: LlmJob, provider: LlmProvider, now: Date = new Date()): Promise<SummaryOutcome> {
  const stats = weeklyStats(loadWeekData(db, job.date));
  let text: string | null = null;
  let textProblem: string | null = null;
  if (stats.daysLogged > 0) {
    const message = buildSummaryMessage(stats);
    const check = (reply: { texto: string }) => summaryTextProblem(reply.texto, message);
    try {
      text = (await callValidated(provider, SUMMARY_SYSTEM, message, summaryJsonSchema, summarySchema, check)).texto;
    } catch (err) {
      if (!(err instanceof InvalidLlmResponseError)) throw err;
      textProblem = err.message;
    }
  }
  inTransaction(db, () => {
    saveWeeklySummary(db, { stats, text, now });
    completeJob(db, job, { weekStart: stats.weekStart, daysLogged: stats.daysLogged, withText: text !== null }, now);
  });
  // Sin días no se llama a Claude. Con días, o respondió (válido o no) o tiró, y entonces no se llega hasta acá.
  return { stats, withText: text !== null, textProblem, calledClaude: stats.daysLogged > 0 };
}

const latestWeeklySummaryJob = (db: Db): LlmJob | undefined =>
  db.select().from(llmJobs).where(eq(llmJobs.kind, "weekly_summary")).orderBy(desc(llmJobs.date), desc(llmJobs.id)).limit(1).get();

/** El último resumen, si falló del todo (24 horas sin Claude) y no quedó guardado: Progreso ofrece reintentarlo. */
export function failedWeeklySummaryJob(db: Db): { id: number; weekStart: string } | null {
  const job = latestWeeklySummaryJob(db);
  if (!job || job.status !== "failed" || hasWeeklySummary(db, job.date)) return null;
  return { id: job.id, weekStart: job.date };
}

/** El último resumen, si se está armando (pending o running) y no quedó guardado: Progreso lo dice, por ejemplo después de "Reintentar". */
export function pendingWeeklySummaryJob(db: Db): LlmJob | null {
  const job = latestWeeklySummaryJob(db);
  if (!job || (job.status !== "pending" && job.status !== "running") || hasWeeklySummary(db, job.date)) return null;
  return job;
}
