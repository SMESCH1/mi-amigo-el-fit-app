import "server-only";
import { readSnapshot, type Db } from "@/db/client";
import { MEALS, type EntryStatus, type Meal } from "@/db/schema";
import { dayTotals, listDay } from "@/diary/entries";
import { todayAR } from "@/lib/dates";
import { isOrphanedRunning, listOpenJobs, type LlmJob } from "@/llm/jobs";
import { getSuggestJob, parseSuggestionResult, type SuggestionResult } from "@/llm/suggest";
import type { Macros } from "@/nutrition/macros";
import { getGoalsForDate } from "@/profile/service";
import { remainingKcal, type Remaining } from "@/ui/remaining";
import { toGoalsDto, type GoalsDto } from "@/ui/view-models/goals";
import { listWater } from "@/water/service";

export type HoyEntry = { id: number; name: string; grams: number; kcal: number; status: EntryStatus };
/** Un texto libre que todavía no es entradas. El lastError no va a la pantalla: puede traer detalles internos. */
export type HoyJob = {
  id: number;
  text: string;
  status: "pending" | "running" | "failed";
  /** Pending que ya falló algún intento o lleva más de 10 minutos: no es "procesando", espera un reintento. */
  waiting: boolean;
};
/** Una opción de "¿Qué como?" como se muestra: sin ids. Los totales los calculó el código. */
export type HoySuggestionOption = { title: string; kcal: number; proteinG: number; items: { name: string; grams: number }[] };
/**
 * La sugerencia del día (plan 6). "pending" incluye la que corre; `waiting`, como en los textos. Una "failed" con
 * `retryable` en false es una lista cuyo resultado no valida: retryJob solo reintenta las falladas de verdad, así que
 * la tarjeta ofrece solo "Descartar". En una "done", `reason` dice por qué no hay opciones (sin_candidatos o
 * meta_cumplida), o es null.
 */
export type HoySuggestion =
  | { id: number; meal: Meal; status: "pending"; waiting: boolean }
  | { id: number; meal: Meal; status: "failed"; retryable: boolean }
  | {
      id: number;
      meal: Meal;
      status: "done";
      remainingKcal: number;
      options: HoySuggestionOption[];
      reason: NonNullable<SuggestionResult["reason"]> | null;
    };

const WAITING_AFTER_MS = 10 * 60_000;
const SOON_MS = 60_000;
export type HoyMeal = { meal: Meal; kcal: number; entries: HoyEntry[]; jobs: HoyJob[] };
export type HoyWater = { totalMl: number; goalMl: number | null; lastEntryId: number | null };

export type HoyView = {
  date: string;
  /** null antes de la primera meta (o si la primera rige desde un día posterior). */
  goals: GoalsDto | null;
  totals: Macros;
  remaining: Remaining | null;
  meals: HoyMeal[];
  water: HoyWater;
  /** Algún texto o sugerencia corriendo, o pendiente con su próximo intento a 60 s o menos y recién creado: la pantalla se refresca sola. */
  hasOpenJobs: boolean;
  /** "¿Qué como?": solo hoy, con metas, con kcal por delante y sin otra sugerencia ese día. */
  canSuggest: boolean;
  suggestion: HoySuggestion | null;
};

type JobTiming = Pick<LlmJob, "status" | "attempts" | "createdAt" | "updatedAt" | "nextAttemptAt">;
const isOld = (job: JobTiming, now: Date) => now.getTime() - Date.parse(job.createdAt) > WAITING_AFTER_MS;
/**
 * Espera con salida: pending que ya falló algún intento o lleva más de 10 minutos, o running huérfano (el worker no
 * volvió). También en el asistente de metas (plan 8).
 */
export const isWaiting = (job: JobTiming, now: Date) =>
  (job.status === "pending" && (job.attempts > 0 || isOld(job, now))) || isOrphanedRunning(job, now);
/** Corre de verdad, o espera su primer intento en menos de un minuto: la pantalla se refresca sola. También en Progreso. */
export const refreshes = (job: JobTiming, now: Date) =>
  (job.status === "running" && !isOrphanedRunning(job, now)) ||
  (job.status === "pending" && Date.parse(job.nextAttemptAt) - now.getTime() <= SOON_MS && !isOld(job, now));

function toSuggestion(job: LlmJob, now: Date): HoySuggestion {
  if (job.status === "done") {
    const result = parseSuggestionResult(job.resultJson);
    // Un resultado que no valida se ve como fallado, pero sin "Probar de nuevo": retryJob no toma un done.
    if (!result) return { id: job.id, meal: job.meal, status: "failed", retryable: false };
    return {
      id: job.id,
      meal: job.meal,
      status: "done",
      reason: result.reason ?? null,
      remainingKcal: result.remaining.kcal,
      options: result.options.map((option) => ({
        title: option.title,
        kcal: option.totals.kcal,
        proteinG: option.totals.proteinG,
        items: option.items.map((item) => ({ name: item.name, grams: item.grams })),
      })),
    };
  }
  if (job.status === "failed") return { id: job.id, meal: job.meal, status: "failed", retryable: true };
  return { id: job.id, meal: job.meal, status: "pending", waiting: isWaiting(job, now) };
}

/**
 * Todo lo que muestra la pantalla Hoy para `date`, sin filas completas de la base. Sale de una sola foto de la base: si
 * el worker cargaba un texto entre dos lecturas, la comida salía vacía, los totales ya lo sumaban, el texto ya no estaba
 * "procesando…" y el refresco automático se apagaba con la pantalla así.
 */
export function getHoyView(db: Db, date: string, now: Date = new Date()): HoyView {
  return readSnapshot(db, () => buildHoyView(db, date, now));
}

function buildHoyView(db: Db, date: string, now: Date): HoyView {
  const entries = listDay(db, date);
  const totals = dayTotals(db, date);
  const goalsRow = getGoalsForDate(db, date);
  const goals = goalsRow ? toGoalsDto(goalsRow) : null;
  const remaining = goals ? remainingKcal(goals.kcal, totals.total.kcal) : null;
  const water = listWater(db, date);
  const jobs = listOpenJobs(db, date);
  // Las sugerencias son solo para hoy. La de un día que ya pasó no se muestra: la borra el worker.
  const isToday = date === todayAR(now);
  const suggestJob = isToday ? getSuggestJob(db, date) : undefined;
  return {
    date,
    goals,
    totals: totals.total,
    remaining,
    meals: MEALS.map((meal) => ({
      meal,
      kcal: totals.byMeal[meal].kcal,
      entries: entries
        .filter((e) => e.meal === meal)
        .map((e) => ({ id: e.id, name: e.foodName, grams: e.grams, kcal: e.kcal, status: e.status })),
      jobs: jobs
        .filter((j) => j.meal === meal)
        .map((j) => ({ id: j.id, text: j.inputText, status: j.status as HoyJob["status"], waiting: isWaiting(j, now) })),
    })),
    water: {
      totalMl: water.reduce((acc, w) => acc + w.ml, 0),
      goalMl: goals?.waterMl ?? null,
      lastEntryId: water.at(-1)?.id ?? null,
    },
    hasOpenJobs: jobs.some((j) => refreshes(j, now)) || (suggestJob !== undefined && refreshes(suggestJob, now)),
    canSuggest: isToday && remaining !== null && !remaining.over && remaining.kcal > 0 && suggestJob === undefined,
    suggestion: suggestJob ? toSuggestion(suggestJob, now) : null,
  };
}
