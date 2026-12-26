import "server-only";
import {
  latestMeasurement, latestWeight, listRecentMeasurements, listRecentWeights, listWeights, movingAverage7,
  type WeightPoint,
} from "@/body/service";
import { readSnapshot, type Db } from "@/db/client";
import { MEASUREMENT_TYPES, type MeasurementType } from "@/db/schema";
import { dailyTotals } from "@/diary/entries";
import { addDays } from "@/lib/dates";
import { failedWeeklySummaryJob, pendingWeeklySummaryJob } from "@/llm/weekly-summary";
import { round1 } from "@/nutrition/macros";
import { measuredGoalsState } from "@/profile/measured-goals";
import { getGoalsForDate } from "@/profile/service";
import { latestWeeklySummary, type WeeklyStats } from "@/summary/weekly-stats";
import type { ProgresoRange } from "@/ui/params";
import type { GastoView } from "@/ui/view-models/gasto";
import { refreshes } from "@/ui/view-models/hoy";

export type IntakeAverage = { value: number; goal: number | null };
export type IntakeView = { days: number; kcal: IntakeAverage; proteinG: IntakeAverage };

export type ProgresoView = {
  today: string;
  range: ProgresoRange;
  /** Primer día del rango del gráfico. */
  fromDate: string;
  weight: {
    latest: { date: string; kg: number } | null;
    /** Media de 7 días del último registro del rango. */
    avg7: number | null;
    /** Cambio de la media entre el primer y el último registro del rango. */
    change: number | null;
    points: WeightPoint[];
  };
  recentWeights: { date: string; kg: number }[];
  /** La última de cada tipo y el cambio contra la anterior (`since` es la fecha de esa anterior). */
  measurements: { type: MeasurementType; latest: { date: string; value: number }; change: number | null; since: string | null }[];
  recentMeasurements: { id: number; date: string; type: MeasurementType; value: number }[];
  intake: IntakeView | null;
  /** "Tu semana" (plan 6): el último resumen guardado. */
  weekly: { stats: WeeklyStats; text: string | null } | null;
  /** El último resumen que falló del todo y no se guardó: la tarjeta ofrece reintentarlo. */
  weeklyFailed: { jobId: number; weekStart: string } | null;
  /** El último resumen se está armando (pending o running), por ejemplo después de "Reintentar". */
  weeklyPending: { weekStart: string } | null;
  /** Ese resumen corre o espera su primer intento en menos de un minuto: la pantalla se refresca sola, como Hoy. */
  hasOpenJobs: boolean;
  /** "Gasto estimado" (plan 11), en la misma foto que el resto (H33). */
  gasto: GastoView;
};

/** Días que promedia "Últimos 7 días". */
const INTAKE_WINDOW = 7;
const RECENT_LIMIT = 10;

export function getProgresoView(db: Db, today: string, range: ProgresoRange, now: Date = new Date()): ProgresoView {
  // Una sola foto de la base, como Hoy: si el worker guardaba el resumen entre dos lecturas, no salía ni el resumen ni
  // "se está armando", y el refresco automático se apagaba. El gasto estimado va en la misma (H33).
  return readSnapshot(db, () => buildProgresoView(db, today, range, now));
}

function buildProgresoView(db: Db, today: string, range: ProgresoRange, now: Date): ProgresoView {
  const fromDate = addDays(today, -(range - 1));
  // La media del primer día del rango necesita los 6 días anteriores.
  const points = movingAverage7(listWeights(db, addDays(fromDate, -6), today)).filter((p) => p.date >= fromDate);
  const latest = latestWeight(db, today);
  // El cambio es contra la medida anterior, sea de cuando sea: las medidas se toman cada tanto (una por mes,
  // por ejemplo) y contra la primera del rango casi nunca habría con qué comparar.
  const measurements = MEASUREMENT_TYPES.flatMap((type) => {
    const last = latestMeasurement(db, type, today);
    if (!last) return [];
    const previous = latestMeasurement(db, type, addDays(last.date, -1));
    return [
      {
        type,
        latest: { date: last.date, value: last.value },
        change: previous ? round1(last.value - previous.value) : null,
        since: previous?.date ?? null,
      },
    ];
  });
  const summary = latestWeeklySummary(db);
  const failed = failedWeeklySummaryJob(db);
  const pendingJob = pendingWeeklySummaryJob(db);
  const pending = pendingJob && (!summary || pendingJob.date > summary.weekStart) ? pendingJob : null;
  // Después del resumen: worker-concurrente.test.ts confirma una comida a mitad de la lectura y espera el gasto de antes.
  const gasto = measuredGoalsState(db, today);
  return {
    today,
    range,
    fromDate,
    weight: {
      latest: latest ? { date: latest.date, kg: latest.kg } : null,
      avg7: points.at(-1)?.avg7 ?? null,
      change: points.length >= 2 ? round1(points[points.length - 1].avg7 - points[0].avg7) : null,
      points,
    },
    recentWeights: listRecentWeights(db, RECENT_LIMIT).map((w) => ({ date: w.date, kg: w.kg })),
    measurements,
    recentMeasurements: listRecentMeasurements(db, RECENT_LIMIT).map((m) => ({ id: m.id, date: m.date, type: m.type, value: m.value })),
    intake: intakeAverages(db, today),
    weekly: summary ? { stats: summary.stats, text: summary.text } : null,
    weeklyFailed: failed && (!summary || failed.weekStart > summary.weekStart) ? { jobId: failed.id, weekStart: failed.weekStart } : null,
    weeklyPending: pending ? { weekStart: pending.date } : null,
    hasOpenJobs: pending !== null && refreshes(pending, now),
    gasto,
  };
}

/**
 * Promedio de kcal y proteína de los 7 días anteriores a hoy (hoy está a medias), solo los días con algo
 * cargado: un día sin registrar no es un día de ayuno. La meta es el promedio de las vigentes esos días.
 * Si alguno de esos días no tenía metas, no hay meta: el promedio de los demás compararía días distintos.
 */
export function intakeAverages(db: Db, today: string): IntakeView | null {
  const days = dailyTotals(db, addDays(today, -INTAKE_WINDOW), addDays(today, -1));
  if (days.length === 0) return null;
  const goals = days.map((d) => getGoalsForDate(db, d.date)).filter((g) => g !== undefined);
  const allDaysHaveGoals = goals.length === days.length;
  const average = (values: number[]) => round1(values.reduce((sum, v) => sum + v, 0) / values.length);
  return {
    days: days.length,
    kcal: { value: average(days.map((d) => d.kcal)), goal: allDaysHaveGoals ? average(goals.map((g) => g.kcal)) : null },
    proteinG: {
      value: average(days.map((d) => d.proteinG)),
      goal: allDaysHaveGoals ? average(goals.map((g) => g.proteinG)) : null,
    },
  };
}
