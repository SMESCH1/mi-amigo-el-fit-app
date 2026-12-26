import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import {
  completeDays, estimateTdee, median, splitDays, tdeeWindow, trendOn, weightTrend, type LoggedDay, type WeighIn,
} from "@/nutrition/adaptive-tdee";

const TODAY = "2026-12-31";
const ago = (n: number) => addDays(TODAY, -n);
/** Un pesaje cada `every` días, desde hace `from` días hasta hoy, con el peso `kg(días atrás)`. */
const weighIns = (from: number, kg: (daysAgo: number) => number, every = 1): WeighIn[] =>
  Array.from({ length: Math.floor(from / every) + 1 }, (_, i) => from - i * every).map((n) => ({ date: ago(n), kg: kg(n) }));
/** Las 4 semanas de comidas, de hace 28 días a ayer. null: ese día no se cargó nada. */
const meals = (kcal: (daysAgo: number) => number | null): LoggedDay[] =>
  Array.from({ length: 28 }, (_, i) => 28 - i).flatMap((n) => {
    const value = kcal(n);
    return value === null ? [] : [{ date: ago(n), kcal: value }];
  });
const estimate = (w: WeighIn[], d: LoggedDay[], bmr = 1780) => estimateTdee({ today: TODAY, weighIns: w, days: d, bmr });
/** Medio kilo por semana menos: hace n días pesaba n × 0,5 / 7 kg más. */
const losing = (n: number) => 80 + (n * 0.5) / 7;

describe("weightTrend y trendOn", () => {
  it("arranca en el primer pesaje y cada día se acerca un 10 % al peso", () => {
    const points = weightTrend([
      { date: ago(1), kg: 81 },
      { date: ago(2), kg: 80 },
    ]);
    expect(points.map((p) => p.trend)).toEqual([80, 80.1]);
  });

  it("después de n días sin pesarse se acerca 1 − 0,9ⁿ, igual que pesándose esos días con el mismo peso", () => {
    const gap = weightTrend([
      { date: ago(3), kg: 80 },
      { date: ago(0), kg: 81 },
    ]);
    expect(gap[1].trend).toBeCloseTo(80.271, 10);
    const daily = weightTrend([{ date: ago(3), kg: 80 }, ...[2, 1, 0].map((n) => ({ date: ago(n), kg: 81 }))]);
    expect(daily.at(-1)?.trend).toBeCloseTo(gap[1].trend, 10);
  });

  it("un pesaje la mueve como si estuviera a 3 kg o menos: un 28,5 entre pesajes de 80 la baja 0,3 kg (H27)", () => {
    const points = weightTrend([
      { date: ago(2), kg: 80 },
      { date: ago(1), kg: 28.5 },
      { date: ago(0), kg: 80 },
    ]);
    expect(points[1].trend).toBeCloseTo(79.7, 10);
    expect(points[2].trend).toBeCloseTo(79.73, 10);
    expect(weightTrend([{ date: ago(1), kg: 80 }, { date: ago(0), kg: 120 }])[1].trend).toBeCloseTo(80.3, 10);
  });

  it("la tendencia de un día es la del último pesaje hasta ese día", () => {
    const points = weightTrend([
      { date: ago(5), kg: 80 },
      { date: ago(2), kg: 82 },
    ]);
    expect(trendOn(points, ago(6))).toBeNull();
    expect(trendOn(points, ago(3))).toBe(80);
    expect(trendOn(points, ago(0))).toBeCloseTo(80.542, 10);
  });
});

describe("completeDays y splitDays", () => {
  it("descarta los días con menos del 60 % de la mediana de lo cargado", () => {
    expect(median([2000, 2100, 1900, 1100, 600])).toBe(1900);
    const days = [2000, 2100, 1900, 1100, 600].map((kcal, i) => ({ date: ago(i + 1), kcal }));
    expect(completeDays(days).map((d) => d.kcal)).toEqual([2000, 2100, 1900]);
  });

  it("también los de más de 2,5 veces la mediana, y dice cuáles quedaron afuera por bajos y por altos (H27)", () => {
    const days = [2000, 2100, 1900, 5000, 5300, 600].map((kcal, i) => ({ date: ago(i + 1), kcal }));
    const split = splitDays(days);
    expect(split.complete.map((d) => d.kcal)).toEqual([2000, 2100, 1900, 5000]);
    expect(split.low.map((d) => d.kcal)).toEqual([600]);
    expect(split.high.map((d) => d.kcal)).toEqual([5300]);
  });
});

describe("tdeeWindow", () => {
  it("las 4 semanas hasta ayer, y los pesajes desde 8 semanas antes", () => {
    expect(tdeeWindow(TODAY)).toEqual({ windowStart: "2026-12-03", windowEnd: "2026-12-30", lookbackStart: "2026-10-08" });
  });
});

describe("estimateTdee", () => {
  it("peso estable y kcal constantes: el gasto es lo que come", () => {
    expect(estimate(weighIns(60, () => 80), meals(() => 2000))).toEqual({
      status: "ok",
      tdee: 2000,
      intakeKcal: 2000,
      trendChangeKg: 0,
      windowStart: "2026-12-03",
      windowEnd: "2026-12-30",
      windowDays: 28,
      completeDays: 28,
      lowDays: 0,
      highDays: 0,
      weighIns: 28,
      daysSinceWeighIn: 0,
      confidence: "alta",
    });
  });

  it("bajando 0,5 kg por semana con 2000 kcal: unas 2550 (2000 + 0,5 × 7700 ÷ 7)", () => {
    const result = estimate(weighIns(70, losing), meals(() => 2000));
    expect(result).toMatchObject({ status: "ok", intakeKcal: 2000, trendChangeKg: -2 });
    expect(result.status === "ok" && result.tdee).toBe(2548);
  });

  it("subiendo 0,25 kg por semana con 3000 kcal: unas 2725", () => {
    const result = estimate(weighIns(70, (n) => 80 - (n * 0.25) / 7), meals(() => 3000), 1900);
    expect(result.status === "ok" && result.tdee).toBe(2726);
  });

  it("con el calentamiento justo (6 semanas de pesajes), la tendencia atrasada subestima unas 40 kcal", () => {
    const result = estimate(weighIns(42, losing), meals(() => 2000));
    expect(result.status === "ok" && result.tdee).toBe(2512);
  });

  it("pesándose día por medio da lo mismo, con confianza media", () => {
    const result = estimate(weighIns(70, losing, 2), meals(() => 2000));
    expect(result).toMatchObject({ status: "ok", weighIns: 14, daysSinceWeighIn: 0, confidence: "media" });
    expect(result.status === "ok" && result.tdee).toBe(2548);
  });

  it("los días sin comidas no son ayuno, y los de menos del 60 % de lo habitual no cuentan", () => {
    // 22 días de 2000, 3 de 700 (a medio cargar) y 3 sin nada. Contando los de 700, daría 1782.
    const days = meals((n) => (n <= 3 ? null : n <= 6 ? 700 : 2000));
    expect(estimate(weighIns(60, () => 80), days)).toMatchObject({
      status: "ok", tdee: 2000, completeDays: 22, lowDays: 3, highDays: 0, confidence: "media",
    });
  });

  it("un ayuno por semana queda afuera, lo dice y baja la confianza a media; uno solo, no (H29)", () => {
    // 24 días de 2200 y 4 de 500: alcanzaría para la confianza alta. Si fueron ayunos de verdad, el gasto real es 1957.
    const fasting = estimate(weighIns(60, () => 80), meals((n) => (n % 7 === 0 ? 500 : 2200)));
    expect(fasting).toMatchObject({ status: "ok", tdee: 2200, completeDays: 24, lowDays: 4, confidence: "media" });
    const once = estimate(weighIns(60, () => 80), meals((n) => (n === 7 ? 500 : 2000)));
    expect(once).toMatchObject({ status: "ok", tdee: 2000, completeDays: 27, lowDays: 1, confidence: "alta" });
  });

  it("un día de 20.000 kcal (5.000 g mal escritos) no entra (H27)", () => {
    const result = estimate(weighIns(60, () => 80), meals((n) => (n === 5 ? 20_000 : 2000)));
    expect(result).toMatchObject({ status: "ok", tdee: 2000, intakeKcal: 2000, completeDays: 27, highDays: 1, confidence: "alta" });
  });

  it("un 28,5 entre pesajes de 80 mueve el gasto menos de 100 kcal, ayer o hace 3 días (H27)", () => {
    for (const daysAgo of [1, 3]) {
      const result = estimate(weighIns(60, (n) => (n === daysAgo ? 28.5 : 80)), meals(() => 2000));
      expect(result).toMatchObject({ status: "ok", confidence: "alta" });
      const tdee = result.status === "ok" ? result.tdee : 0;
      expect(tdee).toBeGreaterThan(2000);
      expect(tdee).toBeLessThan(2100);
    }
  });

  it("si la tendencia cambia más de 4 kg en la ventana, no cierra por los pesajes (H27)", () => {
    // 1,5 kg por semana: la tendencia baja unos 6 kg en 4 semanas, y el gasto daría 3650, menos de 2,5 veces el basal.
    const result = estimate(weighIns(70, (n) => 80 + (n * 1.5) / 7), meals(() => 2000));
    expect(result).toMatchObject({ status: "no_cierra", bmr: 1780, reason: "pesaje" });
    // 0,9 kg por semana todavía se usa.
    expect(estimate(weighIns(70, (n) => 80 + (n * 0.9) / 7), meals(() => 2000))).toMatchObject({ status: "ok" });
  });

  it("sin un pesaje en los últimos 3 días, la confianza es media y dice de cuándo es el último (H31)", () => {
    const upTo = (daysAgo: number) => weighIns(70, losing).filter((w) => w.date <= ago(daysAgo));
    // Pesajes diarios hasta hace 6 días: el cambio de peso queda corto y el gasto da 2430, no 2548.
    expect(estimate(upTo(6), meals(() => 2000))).toMatchObject({
      status: "ok", tdee: 2430, weighIns: 22, daysSinceWeighIn: 6, confidence: "media",
    });
    expect(estimate(upTo(3), meals(() => 2000))).toMatchObject({ daysSinceWeighIn: 3, confidence: "media" });
    expect(estimate(upTo(2), meals(() => 2000))).toMatchObject({ daysSinceWeighIn: 2, confidence: "alta" });
  });

  it("sin los datos mínimos no estima: dice qué falta y cuántos días, si se pesa y carga todo desde hoy", () => {
    expect(estimate(weighIns(10, () => 80), meals((n) => (n <= 10 ? 2000 : null)))).toEqual({
      status: "faltan_datos",
      requirements: {
        history: { have: 10, need: 42 },
        weeks: { have: 2, need: 6 },
        weighIns: { have: 11, need: 8 },
        completeDays: { have: 10, need: 20 },
      },
      daysMissing: 32,
    });
    expect(estimate([], [])).toMatchObject({ status: "faltan_datos", daysMissing: 42 });
  });

  it("dos semanas sin pesarse: espera a que el hueco salga de las últimas 6 semanas", () => {
    const withGap = weighIns(60, () => 80).filter((w) => w.date < ago(34) || w.date > ago(21));
    expect(estimate(withGap, meals(() => 2000))).toMatchObject({
      status: "faltan_datos",
      requirements: { weeks: { have: 4, need: 6 } },
      daysMissing: 15,
    });
  });

  it("un gasto menor que el basal, o de más de 2,5 veces el basal, no cierra", () => {
    expect(estimate(weighIns(60, () => 80), meals(() => 1500))).toEqual({ status: "no_cierra", tdee: 1500, bmr: 1780, reason: "bajo" });
    expect(estimate(weighIns(60, () => 80), meals(() => 4500))).toEqual({ status: "no_cierra", tdee: 4500, bmr: 1780, reason: "alto" });
  });
});
