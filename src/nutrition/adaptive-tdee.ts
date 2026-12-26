import { addDays, daysBetween } from "@/lib/dates";
import { KCAL_PER_KG } from "@/nutrition/body";
import { round1 } from "@/nutrition/macros";

/** Cuánto se acerca la tendencia a cada pesaje: la media exponencial de The Hacker's Diet (plan 11, decisión 2). */
export const TREND_ALPHA = 0.1;
/** Días de comidas que promedia el gasto: 4 semanas, hasta ayer (hoy está a medias). Múltiplo de 7: pesan igual los fines de semana. */
export const WINDOW_DAYS = 28;
/** Semanas de pesajes antes de la ventana, para que el atraso de la tendencia no achique el cambio (decisión 3). */
export const WARMUP_DAYS = 14;
/** Pesajes que se leen antes de la ventana. Con 0,9^56 ≈ 0,3 %, lo anterior ya no mueve la tendencia. */
export const TREND_LOOKBACK_DAYS = 56;
/** Días completos en la ventana: el mínimo para estimar y el de la confianza alta (decisión 4). */
export const MIN_COMPLETE_DAYS = 20;
export const HIGH_COMPLETE_DAYS = 24;
/** Pesajes en las últimas 4 semanas: 2 por semana como mínimo y 4 para la confianza alta. */
export const MIN_WINDOW_WEIGH_INS = 8;
export const HIGH_WINDOW_WEIGH_INS = 16;
/** Desde hace cuántos días tiene que haber pesajes: la ventana y el calentamiento. */
export const MIN_HISTORY_DAYS = WINDOW_DAYS + WARMUP_DAYS;
/** Semanas que piden al menos un pesaje cada una: las mismas 6. */
export const WEEKS_WITH_WEIGH_IN = MIN_HISTORY_DAYS / 7;
/** Un día con menos de esta parte de la mediana de los días cargados se toma como incompleto (decisión 5). */
export const INCOMPLETE_SHARE = 0.6;
/** Un día con más de estas veces la mediana es casi seguro un error de carga, como 5.000 g por 500 (revisión, H27). */
export const MAX_DAY_PER_MEDIAN = 2.5;
/** Con esta cantidad de días descartados por bajos, la confianza es media: si fueron livianos de verdad, el gasto da alto (H29). */
export const LOW_DAYS_FOR_MEDIUM = 2;
/** La confianza alta pide un pesaje en los últimos 3 días, hoy incluido: sin él, el cambio de peso queda corto (H31). */
export const RECENT_WEIGH_IN_DAYS = 3;
/** Lo más que un pesaje puede separarse de la tendencia: un 28,5 por 82,5 la mueve 0,3 kg y no 5 (H27). */
export const MAX_WEIGH_IN_DEVIATION_KG = 3;
/** Más de esto de cambio de la tendencia en la ventana (1 kg por semana) no se usa: hay pesajes que no cierran (H27). */
export const MAX_TREND_CHANGE_KG = 4;
/** Un gasto de más de esto por el basal no es creíble (decisión 6). Uno menor que el basal, tampoco. */
export const MAX_TDEE_PER_BMR = 2.5;

export type WeighIn = { date: string; kg: number };
/** Un día con comidas cargadas. Un día sin nada no va: no se sabe cuánto comió, no comió 0. */
export type LoggedDay = { date: string; kcal: number };
export type TrendPoint = { date: string; kg: number; trend: number };
export type TdeeConfidence = "alta" | "media";

/** Lo que hay y lo que hace falta de cada requisito, para mostrar qué falta. */
export type Requirement = { have: number; need: number };
export type TdeeRequirements = {
  /** Días desde el primer pesaje hasta hoy. */
  history: Requirement;
  /** De las últimas 6 semanas, las que tienen al menos un pesaje. */
  weeks: Requirement;
  /** Pesajes en las últimas 4 semanas, hoy incluido. */
  weighIns: Requirement;
  /** Días completos en la ventana. */
  completeDays: Requirement;
};

export type TdeeEstimate =
  | {
      status: "ok";
      /** El gasto medido, en kcal por día. */
      tdee: number;
      /** Promedio de los días completos de la ventana. */
      intakeKcal: number;
      /** Cambio de la tendencia del peso en la ventana, con un decimal. */
      trendChangeKg: number;
      windowStart: string;
      windowEnd: string;
      windowDays: number;
      completeDays: number;
      /** Días de la ventana que no cuentan por tener menos del 60 % de la mediana. */
      lowDays: number;
      /** Días de la ventana que no cuentan por tener más de 2,5 veces la mediana. */
      highDays: number;
      weighIns: number;
      /** Días desde el último pesaje hasta hoy: 0 si se pesó hoy. */
      daysSinceWeighIn: number;
      confidence: TdeeConfidence;
    }
  | { status: "faltan_datos"; requirements: TdeeRequirements; /** Si se pesa y carga todo desde hoy. */ daysMissing: number }
  | { status: "no_cierra"; tdee: number; bmr: number; reason: TdeeMismatch };

/** Por qué no cierra: menos que el basal, más de 2,5 veces el basal, o la tendencia cambió más de 4 kg en la ventana. */
export type TdeeMismatch = "bajo" | "alto" | "pesaje";

export type TdeeInput = {
  today: string;
  /** Pesajes desde `lookbackStart` (tdeeWindow) hasta hoy. */
  weighIns: readonly WeighIn[];
  /** Días con comidas cargadas en la ventana. */
  days: readonly LoggedDay[];
  /** El basal de la fórmula: un gasto menor no es creíble. */
  bmr: number;
};

/**
 * Las fechas de la cuenta para `today`: la ventana de comidas (las 4 semanas hasta ayer) y desde cuándo se leen pesajes.
 * La tendencia va de la mañana del primer día de la ventana a la de hoy: el peso de hoy ya refleja lo que se comió ayer.
 */
export function tdeeWindow(today: string): { windowStart: string; windowEnd: string; lookbackStart: string } {
  const windowStart = addDays(today, -WINDOW_DAYS);
  return { windowStart, windowEnd: addDays(today, -1), lookbackStart: addDays(windowStart, -TREND_LOOKBACK_DAYS) };
}

/**
 * La tendencia del peso (The Hacker's Diet): arranca en el primer pesaje y cada pesaje la acerca un 10 % de la diferencia.
 * Después de n días sin pesarse, la acerca 1 − 0,9ⁿ, como si esos días hubiera pesado lo mismo (metodología de tdeemon).
 * La diferencia se acota a ±3 kg: un pesaje mal escrito mueve la tendencia 0,3 kg como mucho (H27).
 */
export function weightTrend(weighIns: readonly WeighIn[]): TrendPoint[] {
  const sorted = [...weighIns].sort((a, b) => a.date.localeCompare(b.date));
  const points: TrendPoint[] = [];
  for (const w of sorted) {
    const previous = points.at(-1);
    if (!previous) {
      points.push({ date: w.date, kg: w.kg, trend: w.kg });
      continue;
    }
    const pull = 1 - (1 - TREND_ALPHA) ** daysBetween(previous.date, w.date);
    const diff = Math.min(MAX_WEIGH_IN_DEVIATION_KG, Math.max(-MAX_WEIGH_IN_DEVIATION_KG, w.kg - previous.trend));
    points.push({ date: w.date, kg: w.kg, trend: previous.trend + pull * diff });
  }
  return points;
}

/** La tendencia en una fecha: la del último pesaje hasta ese día, o null si no hay ninguno. */
export function trendOn(points: readonly TrendPoint[], date: string): number | null {
  let value: number | null = null;
  for (const p of points) {
    if (p.date > date) break;
    value = p.trend;
  }
  return value;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Separa los días cargados en completos, bajos y altos. Completos: del 60 % de la mediana a 2,5 veces la mediana.
 * Un día muy por debajo de lo habitual suele ser un día a medio cargar, y bajaría el gasto; uno muy por encima, unos
 * gramos mal escritos (H27), y lo subiría. Así se ajusta solo a lo que come cada uno, sin depender de la meta.
 */
export function splitDays(days: readonly LoggedDay[]): { complete: LoggedDay[]; low: LoggedDay[]; high: LoggedDay[] } {
  const middle = median(days.map((d) => d.kcal));
  const lowLimit = INCOMPLETE_SHARE * middle;
  // Con la mediana en 0 no hay "lo habitual" contra qué comparar por arriba.
  const highLimit = middle > 0 ? MAX_DAY_PER_MEDIAN * middle : Infinity;
  return {
    complete: days.filter((d) => d.kcal >= lowLimit && d.kcal <= highLimit),
    low: days.filter((d) => d.kcal < lowLimit),
    high: days.filter((d) => d.kcal > highLimit),
  };
}

/** Los días completos: ver `splitDays`. */
export function completeDays(days: readonly LoggedDay[]): LoggedDay[] {
  return splitDays(days).complete;
}

function requirementsFor(today: string, weighIns: readonly WeighIn[], days: readonly LoggedDay[]): TdeeRequirements {
  const { windowStart, windowEnd } = tdeeWindow(today);
  const dates = weighIns.map((w) => w.date).filter((date) => date <= today).sort();
  const first = dates[0];
  let weeks = 0;
  for (let week = 0; week < WEEKS_WITH_WEIGH_IN; week++) {
    const end = addDays(today, -7 * week);
    const start = addDays(end, -6);
    if (dates.some((date) => date >= start && date <= end)) weeks++;
  }
  const inWindow = days.filter((d) => d.date >= windowStart && d.date <= windowEnd);
  return {
    history: { have: first ? daysBetween(first, today) : 0, need: MIN_HISTORY_DAYS },
    weeks: { have: weeks, need: WEEKS_WITH_WEIGH_IN },
    weighIns: { have: dates.filter((date) => date > windowStart).length, need: MIN_WINDOW_WEIGH_INS },
    completeDays: { have: completeDays(inWindow).length, need: MIN_COMPLETE_DAYS },
  };
}

const met = (r: TdeeRequirements) => Object.values(r).every((x) => x.have >= x.need);

/**
 * Cuántos días faltan si desde hoy se pesa todos los días y carga todo lo que come: se prueba día por día, con días
 * completos (la mediana de lo cargado) y un pesaje por día. A los 42 días se cumple todo seguro.
 */
function daysMissing(input: TdeeInput): number {
  const kcal = median(input.days.map((d) => d.kcal)) || 2000;
  const kg = input.weighIns.at(-1)?.kg ?? 70;
  for (let ahead = 1; ahead < MIN_HISTORY_DAYS; ahead++) {
    const future = addDays(input.today, ahead);
    const newDates = Array.from({ length: ahead + 1 }, (_, i) => addDays(input.today, i));
    const weighIns = [...input.weighIns.filter((w) => w.date < input.today), ...newDates.map((date) => ({ date, kg }))];
    const days = [...input.days.filter((d) => d.date < input.today), ...newDates.slice(0, -1).map((date) => ({ date, kcal }))];
    if (met(requirementsFor(future, weighIns, days))) return ahead;
  }
  return MIN_HISTORY_DAYS;
}

/**
 * El gasto medido (plan 11), con la metodología de tdeemon y The Hacker's Diet:
 * gasto = kcal promedio de los días completos − cambio de la tendencia × 7.700 kcal/kg ÷ 28 días.
 * Sin los datos mínimos no se estima: devuelve qué falta. No se usa (`no_cierra`) si la tendencia cambió más de 4 kg en
 * la ventana (hay pesajes mal escritos), ni un resultado menor que el basal o de más de 2,5 veces el basal: casi seguro
 * faltan comidas por cargar o hay un pesaje mal escrito.
 * La confianza alta pide 24 días completos, 16 pesajes, menos de 2 días descartados por bajos y un pesaje en los
 * últimos 3 días.
 */
export function estimateTdee(input: TdeeInput): TdeeEstimate {
  const requirements = requirementsFor(input.today, input.weighIns, input.days);
  if (!met(requirements)) return { status: "faltan_datos", requirements, daysMissing: daysMissing(input) };
  const { windowStart, windowEnd } = tdeeWindow(input.today);
  const days = splitDays(input.days.filter((d) => d.date >= windowStart && d.date <= windowEnd));
  const intake = days.complete.reduce((sum, d) => sum + d.kcal, 0) / days.complete.length;
  const weighIns = input.weighIns.filter((w) => w.date <= input.today);
  const points = weightTrend(weighIns);
  // Con los requisitos cumplidos hay pesajes antes de la ventana: ninguna de las dos es null.
  const change = (trendOn(points, input.today) ?? 0) - (trendOn(points, windowStart) ?? 0);
  const tdee = Math.round(intake - (change * KCAL_PER_KG) / WINDOW_DAYS);
  if (Math.abs(change) > MAX_TREND_CHANGE_KG) return { status: "no_cierra", tdee, bmr: input.bmr, reason: "pesaje" };
  if (tdee < input.bmr) return { status: "no_cierra", tdee, bmr: input.bmr, reason: "bajo" };
  if (tdee > input.bmr * MAX_TDEE_PER_BMR) return { status: "no_cierra", tdee, bmr: input.bmr, reason: "alto" };
  const lastWeighIn = points.at(-1)?.date ?? input.today;
  const daysSinceWeighIn = daysBetween(lastWeighIn, input.today);
  const high =
    requirements.completeDays.have >= HIGH_COMPLETE_DAYS &&
    requirements.weighIns.have >= HIGH_WINDOW_WEIGH_INS &&
    days.low.length < LOW_DAYS_FOR_MEDIUM &&
    daysSinceWeighIn < RECENT_WEIGH_IN_DAYS;
  return {
    status: "ok",
    tdee,
    intakeKcal: Math.round(intake),
    trendChangeKg: round1(change) || 0,
    windowStart,
    windowEnd,
    windowDays: WINDOW_DAYS,
    completeDays: requirements.completeDays.have,
    lowDays: days.low.length,
    highDays: days.high.length,
    weighIns: requirements.weighIns.have,
    daysSinceWeighIn,
    confidence: high ? "alta" : "media",
  };
}
