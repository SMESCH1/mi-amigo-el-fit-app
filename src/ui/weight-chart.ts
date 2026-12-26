// Solo el tipo: import type se borra al compilar y no trae drizzle ni la base a quien importe este módulo.
import type { WeightPoint } from "@/body/service";
import { daysBetween } from "@/lib/dates";
import { round1 } from "@/nutrition/macros";

export type WeightChart = {
  width: number;
  height: number;
  /** Bordes de la zona de datos, para las guías horizontales. */
  plotLeft: number;
  plotRight: number;
  minKg: number;
  maxKg: number;
  /** Un punto por registro. */
  dots: { x: number; y: number }[];
  /** La media de 7 días, como path de SVG. */
  avgPath: string;
  /** La última media: ahí va la medición lima. */
  last: { x: number; y: number };
  /** Rótulos del eje de peso: arriba y abajo. */
  yTicks: { kg: number; y: number }[];
  /** Rótulos del eje de fechas: el principio y el fin del rango. */
  xLabels: { date: string; x: number }[];
};

const WIDTH = 320;
const HEIGHT = 160;
const PAD = { top: 12, right: 8, bottom: 22, left: 34 } as const;
/** Aire arriba y abajo de los valores, en kg. */
const MARGIN_KG = 0.3;
/** Alto mínimo del eje: con menos, medio kilo de ruido parece un salto. */
const MIN_SPAN_KG = 2;

/**
 * Geometría del gráfico de peso, en un viewBox de 320 × 160. Las fechas se ubican por días desde
 * `fromDate`, así un hueco sin registros se ve como hueco. `points` viene ordenado por fecha y dentro
 * del rango (sale de movingAverage7). Con menos de dos registros no hay gráfico.
 */
export function weightChart(points: readonly WeightPoint[], fromDate: string, toDate: string): WeightChart | null {
  if (points.length < 2) return null;
  const spanDays = Math.max(1, daysBetween(fromDate, toDate));
  const values = points.flatMap((p) => [p.kg, p.avg7]);
  let minKg = Math.floor((Math.min(...values) - MARGIN_KG) * 2) / 2;
  let maxKg = Math.ceil((Math.max(...values) + MARGIN_KG) * 2) / 2;
  if (maxKg - minKg < MIN_SPAN_KG) {
    const middle = (minKg + maxKg) / 2;
    minKg = Math.floor((middle - MIN_SPAN_KG / 2) * 2) / 2;
    maxKg = minKg + MIN_SPAN_KG;
  }
  const plotRight = WIDTH - PAD.right;
  const plotWidth = plotRight - PAD.left;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (date: string) => round1(PAD.left + (daysBetween(fromDate, date) / spanDays) * plotWidth);
  const y = (kg: number) => round1(PAD.top + ((maxKg - kg) / (maxKg - minKg)) * plotHeight);
  const avg = points.map((p) => ({ x: x(p.date), y: y(p.avg7) }));
  return {
    width: WIDTH,
    height: HEIGHT,
    plotLeft: PAD.left,
    plotRight,
    minKg,
    maxKg,
    dots: points.map((p) => ({ x: x(p.date), y: y(p.kg) })),
    avgPath: avg.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" "),
    last: avg[avg.length - 1],
    yTicks: [
      { kg: maxKg, y: y(maxKg) },
      { kg: minKg, y: y(minKg) },
    ],
    xLabels: [
      { date: fromDate, x: PAD.left },
      { date: toDate, x: plotRight },
    ],
  };
}
