import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { listWeights, movingAverage7 } from "@/body/service";
import type { Db } from "@/db/client";
import { weeklySummaries } from "@/db/schema";
import { countUnreviewed, dailyTotals } from "@/diary/entries";
import { addDays, isoWeekday } from "@/lib/dates";
import { round1 } from "@/nutrition/macros";
import { getGoalsForDate } from "@/profile/service";
import { waterTotal } from "@/water/service";

/** Un día de la semana, con lo que hace falta para los números. `logged`: tiene comidas cargadas. */
export type DayData = {
  date: string;
  logged: boolean;
  kcal: number;
  proteinG: number;
  waterMl: number;
  goal: { kcal: number; proteinG: number; waterMl: number } | null;
};
/** La semana de lunes a domingo, con los pesos desde 6 días antes (para la media del lunes). */
export type WeekData = { weekStart: string; days: DayData[]; weights: { date: string; kg: number }[]; unreviewed: number };

const average = z.object({ avg: z.number(), goal: z.number().nullable() });

/** Los números del resumen. Van a stats_json tal cual y se vuelven a validar al leerlos. */
export const weeklyStatsSchema = z.object({
  weekStart: z.iso.date(),
  weekEnd: z.iso.date(),
  daysLogged: z.number().int().min(0).max(7),
  kcal: average.nullable(),
  daysOverGoal: z.number().int().min(0).max(7).nullable(),
  proteinG: average.nullable(),
  waterMl: average.extend({ days: z.number().int().min(1).max(7) }).nullable(),
  weight: z.object({ first: z.number(), last: z.number(), change: z.number(), firstDate: z.iso.date(), lastDate: z.iso.date() }).nullable(),
  unreviewed: z.number().int().min(0),
});
export type WeeklyStats = z.infer<typeof weeklyStatsSchema>;

export function assertMonday(date: string): void {
  if (isoWeekday(date) !== 1) throw new Error(`La semana empieza en lunes: ${date}`);
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
/** Las metas de esos días, o null si alguno no tenía: el promedio de los demás compararía días distintos (como en Progreso). */
const goalsOf = (days: DayData[]) => (days.every((d) => d.goal !== null) ? days.map((d) => d.goal as NonNullable<DayData["goal"]>) : null);

/**
 * Los números de una semana (plan 6). Función pura: los datos los lee loadWeekData.
 * - Calorías y proteína: promedio de los días con comidas registradas. Un día sin registrar no es un día de ayuno.
 * - Días por encima: los registrados con más kcal que su meta, redondeando como "Te quedan".
 * - Agua: promedio de los días con agua registrada.
 * - Peso: la primera y la última media de 7 días que caen dentro de la semana.
 */
export function weeklyStats(data: WeekData): WeeklyStats {
  const weekEnd = addDays(data.weekStart, 6);
  const logged = data.days.filter((d) => d.logged);
  const loggedGoals = goalsOf(logged);
  const withGoal = logged.filter((d) => d.goal !== null);
  const watered = data.days.filter((d) => d.waterMl > 0);
  const waterGoals = goalsOf(watered);
  const points = movingAverage7(data.weights).filter((p) => p.date >= data.weekStart && p.date <= weekEnd);
  const first = points[0];
  const last = points.at(-1);
  return {
    weekStart: data.weekStart,
    weekEnd,
    daysLogged: logged.length,
    kcal:
      logged.length === 0
        ? null
        : { avg: Math.round(mean(logged.map((d) => d.kcal))), goal: loggedGoals ? Math.round(mean(loggedGoals.map((g) => g.kcal))) : null },
    daysOverGoal: withGoal.length === 0 ? null : withGoal.filter((d) => Math.round(d.kcal) > Math.round(d.goal?.kcal ?? Infinity)).length,
    proteinG:
      logged.length === 0
        ? null
        : { avg: Math.round(mean(logged.map((d) => d.proteinG))), goal: loggedGoals ? Math.round(mean(loggedGoals.map((g) => g.proteinG))) : null },
    waterMl:
      watered.length === 0
        ? null
        : {
            avg: Math.round(mean(watered.map((d) => d.waterMl))),
            goal: waterGoals ? Math.round(mean(waterGoals.map((g) => g.waterMl))) : null,
            days: watered.length,
          },
    weight:
      first && last
        ? { first: first.avg7, last: last.avg7, change: round1(last.avg7 - first.avg7), firstDate: first.date, lastDate: last.date }
        : null,
    unreviewed: data.unreviewed,
  };
}

/** Lee de la base todo lo que necesita weeklyStats para la semana que empieza en `weekStart` (un lunes). */
export function loadWeekData(db: Db, weekStart: string): WeekData {
  assertMonday(weekStart);
  const weekEnd = addDays(weekStart, 6);
  const totals = new Map(dailyTotals(db, weekStart, weekEnd).map((d) => [d.date, d]));
  const days = Array.from({ length: 7 }, (_, i): DayData => {
    const date = addDays(weekStart, i);
    const total = totals.get(date);
    const goal = getGoalsForDate(db, date);
    return {
      date,
      logged: total !== undefined,
      kcal: total?.kcal ?? 0,
      proteinG: total?.proteinG ?? 0,
      waterMl: waterTotal(db, date),
      goal: goal ? { kcal: goal.kcal, proteinG: goal.proteinG, waterMl: goal.waterMl } : null,
    };
  });
  const weights = listWeights(db, addDays(weekStart, -6), weekEnd).map((w) => ({ date: w.date, kg: w.kg }));
  return { weekStart, days, weights, unreviewed: countUnreviewed(db, weekStart, weekEnd) };
}

export type WeeklySummary = { weekStart: string; stats: WeeklyStats; text: string | null; createdAt: string };

/** Guarda el resumen de una semana, o lo rehace si ya estaba. El worker lo llama en la transacción que completa el job. */
export function saveWeeklySummary(db: Db, input: { stats: WeeklyStats; text: string | null; now?: Date }): void {
  const stats = weeklyStatsSchema.parse(input.stats);
  const values = { statsJson: JSON.stringify(stats), text: input.text, createdAt: (input.now ?? new Date()).toISOString() };
  db.insert(weeklySummaries)
    .values({ weekStart: stats.weekStart, ...values })
    .onConflictDoUpdate({ target: weeklySummaries.weekStart, set: values })
    .run();
}

/** El último resumen, o null. Unos números que no validan cuentan como ninguno. */
export function latestWeeklySummary(db: Db): WeeklySummary | null {
  const row = db.select().from(weeklySummaries).orderBy(desc(weeklySummaries.weekStart)).limit(1).get();
  if (!row) return null;
  try {
    const stats = weeklyStatsSchema.safeParse(JSON.parse(row.statsJson));
    return stats.success ? { weekStart: row.weekStart, stats: stats.data, text: row.text, createdAt: row.createdAt } : null;
  } catch {
    return null;
  }
}

export function hasWeeklySummary(db: Db, weekStart: string): boolean {
  return db.select({ weekStart: weeklySummaries.weekStart }).from(weeklySummaries).where(eq(weeklySummaries.weekStart, weekStart)).get() !== undefined;
}
