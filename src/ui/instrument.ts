import { round1 } from "@/nutrition/macros";
import { formatInt } from "@/ui/format";

/** La pista llega al 120 % de la meta: la marca de la meta queda en 1/1,2 (83,3 %) y se ve el exceso. */
export const SCALE_OVER_GOAL = 1.2;

function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

export type InstrumentScale = {
  /** Medición hasta la meta, en % del ancho de la pista. */
  fillPct: number;
  /** Tramo pasado de la meta: arranca en markPct y llega como mucho al final de la pista. */
  overPct: number;
  /** Posición de la marca de la meta. */
  markPct: number;
  /** Cuánto se pasó de la meta, redondeado. 0 si no se pasó. */
  overAmount: number;
};

export function instrumentScale(rawValue: number, rawGoal: number): InstrumentScale {
  const v = Math.max(0, finite(rawValue));
  const goal = finite(rawGoal);
  if (goal <= 0) {
    const overAmount = Math.round(v);
    return { fillPct: 0, overPct: overAmount > 0 ? 100 : 0, markPct: 0, overAmount };
  }
  const max = goal * SCALE_OVER_GOAL;
  const pct = (n: number) => round1((n / max) * 100);
  const overAmount = Math.max(0, Math.round(v) - Math.round(goal));
  return {
    fillPct: pct(Math.min(v, goal)),
    overPct: overAmount > 0 ? pct(Math.min(v, max) - goal) : 0,
    markPct: pct(goal),
    overAmount,
  };
}

export type ScaleAlign = "start" | "center" | "end";

export type DayScaleLayout = {
  /** Fin de la escala: un poco más que la meta (o que lo comido, si se pasó), redondeado a 500. */
  maxKcal: number;
  goalPct: number;
  /** Dónde va el punto de la medición. */
  consumedPct: number;
  /** Medición en tinta, hasta la meta. */
  fillPct: number;
  /** Tramo pasado de la meta, en bermellón. */
  overPct: number;
  /** Marcas con rótulo. Se saltean las que chocarían con el rótulo de la meta o se saldrían del borde. */
  ticks: { kcal: number; pct: number }[];
  /** Cómo se alinean la lectura de la medición y el rótulo de la meta, para no salirse de la escala. */
  readingAlign: ScaleAlign;
  goalAlign: ScaleAlign;
};

const SCALE_STEP = 500;
/** Más intervalos que estos y los rótulos de las marcas se pisan: el paso se duplica. */
const MAX_TICK_INTERVALS = 7;
/**
 * Ancho de los rótulos en % de la escala, medido en el iPhone más angosto (311 px útiles; Plex Mono de
 * 10 px ocupa 6 px por carácter): "meta 2.207" mide unos 60 px y "1.000", unos 30.
 */
const GOAL_LABEL_PCT = 20;
const TICK_LABEL_PCT = 10;
/** Separación mínima entre dos rótulos, en % de la escala. */
const LABEL_GAP_PCT = 2;

function alignFor(pct: number): ScaleAlign {
  if (pct < 10) return "start";
  if (pct > 90) return "end";
  return "center";
}

/** Tramo que ocupa un rótulo de ancho `width` puesto en `pct` con esa alineación. */
function labelSpan(pct: number, width: number, align: ScaleAlign): [number, number] {
  if (align === "start") return [pct, pct + width];
  if (align === "end") return [pct - width, pct];
  return [pct - width / 2, pct + width / 2];
}

function overlaps([a1, a2]: [number, number], [b1, b2]: [number, number]): boolean {
  return a1 < b2 + LABEL_GAP_PCT && b1 < a2 + LABEL_GAP_PCT;
}

/** Escala de kcal del día (la medición del instrumento): de 0 a un poco más que la meta. */
export function dayScale(rawConsumed: number, rawGoal: number): DayScaleLayout {
  const consumed = Math.max(0, finite(rawConsumed));
  const goal = Math.max(0, finite(rawGoal));
  const maxKcal = Math.max(SCALE_STEP, Math.ceil(Math.max(goal * 1.1, consumed * 1.05) / SCALE_STEP) * SCALE_STEP);
  const pct = (n: number) => round1((n / maxKcal) * 100);
  const goalPct = pct(goal);
  const consumedPct = pct(Math.min(consumed, maxKcal));

  // Centrado, el rótulo de la meta no se sale: cuando la meta define la escala, queda en 90,9 % como mucho.
  // Solo va hacia la derecha si comiste tanto que la meta quedó pegada al 0.
  const goalAlign: ScaleAlign = goalPct < 10 ? "start" : "center";
  const goalLabel = labelSpan(goalPct, GOAL_LABEL_PCT, goalAlign);

  let tickStep = maxKcal < 2000 ? 500 : 1000;
  while (maxKcal / tickStep > MAX_TICK_INTERVALS) tickStep *= 2;
  const ticks: DayScaleLayout["ticks"] = [];
  for (let kcal = 0; kcal <= maxKcal; kcal += tickStep) {
    const p = pct(kcal);
    // El 0 se alinea a la izquierda (como en DayScale); las demás, centradas. Más allá del 95 % se saldrían.
    const label = labelSpan(p, TICK_LABEL_PCT, kcal === 0 ? "start" : "center");
    if (p <= 95 && !overlaps(label, goalLabel)) ticks.push({ kcal, pct: p });
  }
  return {
    maxKcal,
    goalPct,
    consumedPct,
    fillPct: pct(Math.min(consumed, goal)),
    overPct: consumed > goal ? round1(consumedPct - goalPct) : 0,
    ticks,
    readingAlign: alignFor(consumedPct),
    goalAlign,
  };
}

export type WaterGlasses = { mlPerGlass: number; count: number; filled: number };

/**
 * Vasos hasta la meta de agua: de 250 ml, o más grandes si no entrarían 16. Sin meta, null.
 * Todos llenos recién al llegar a la meta; hasta entonces, el último queda vacío aunque la meta no sea
 * múltiplo del vaso (con meta 2.600, 2.600 ml son 11 de 11 y 2.550 ml, 10 de 11).
 */
export function waterGlasses(rawTotal: number, rawGoal: number): WaterGlasses | null {
  const goal = finite(rawGoal);
  if (goal <= 0) return null;
  const total = Math.max(0, finite(rawTotal));
  let mlPerGlass = 250;
  while (Math.ceil(goal / mlPerGlass) > 16) mlPerGlass *= 2;
  const count = Math.ceil(goal / mlPerGlass);
  const filled = total >= goal ? count : Math.min(count - 1, Math.floor(total / mlPerGlass));
  return { mlPerGlass, count, filled };
}

export type InstrumentReading = { text: string; overText: string | null };

/** "62 de 144 g". Si se pasó, además "4 g de más". */
export function instrumentReading(rawValue: number, rawGoal: number, unit: string): InstrumentReading {
  const value = Math.max(0, finite(rawValue));
  const goal = finite(rawGoal);
  const over = Math.round(value) - Math.round(goal);
  return {
    text: `${formatInt(value)} de ${formatInt(goal)} ${unit}`,
    overText: over > 0 ? `${formatInt(over)} ${unit} de más` : null,
  };
}
