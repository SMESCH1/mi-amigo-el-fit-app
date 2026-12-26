import { describe, expect, it } from "vitest";
import { logWeight } from "@/body/service";
import { weeklySummaries } from "@/db/schema";
import { addEntry } from "@/diary/entries";
import { saveGoals } from "@/profile/service";
import { latestWeeklySummary, loadWeekData, saveWeeklySummary, weeklyStats, type DayData, type WeekData } from "@/summary/weekly-stats";
import { testDb } from "@/test/db";
import { makeFood, WEEK_STATS } from "@/test/factories";
import { addWater } from "@/water/service";

const GOAL = { kcal: 2000, proteinG: 150, waterMl: 2500 };
const day = (date: string, o: Partial<DayData> = {}): DayData => ({ date, logged: false, kcal: 0, proteinG: 0, waterMl: 0, goal: GOAL, ...o });

/** La semana del lunes 2 al domingo 8 de noviembre de 2026. */
const WEEK: WeekData = {
  weekStart: "2026-11-02",
  days: [
    day("2026-11-02", { logged: true, kcal: 2100, proteinG: 140, waterMl: 2000 }),
    day("2026-11-03", { logged: true, kcal: 1800, proteinG: 160, waterMl: 3000 }),
    day("2026-11-04"),
    day("2026-11-05", { logged: true, kcal: 2300, proteinG: 120 }),
    day("2026-11-06", { logged: true, kcal: 1900, proteinG: 150, waterMl: 1500 }),
    day("2026-11-07", { waterMl: 500 }),
    day("2026-11-08", { logged: true, kcal: 2000.4, proteinG: 130 }),
  ],
  // La del 30 de octubre entra en la media del 2 de noviembre.
  weights: [
    { date: "2026-10-30", kg: 83 },
    { date: "2026-11-02", kg: 82.6 },
    { date: "2026-11-08", kg: 82 },
  ],
  unreviewed: 3,
};

describe("weeklyStats", () => {
  it("los números de la semana: promedios de los días registrados, días por encima, agua, peso y sin revisar", () => {
    expect(weeklyStats(WEEK)).toEqual(WEEK_STATS);
  });

  it("si algún día registrado no tenía metas, no compara contra las de los demás", () => {
    const days = WEEK.days.map((d, i) => (i === 0 ? { ...d, goal: null } : d));
    const stats = weeklyStats({ ...WEEK, days });
    expect(stats.kcal).toEqual({ avg: 2020, goal: null });
    expect(stats.proteinG).toEqual({ avg: 140, goal: null });
    expect(stats.daysOverGoal).toBe(1); // solo los días con meta: el 5 (2300)
    expect(stats.waterMl?.goal).toBeNull();
  });

  it("una semana sin registros: sin promedios, sin peso y sin días por encima", () => {
    const empty = weeklyStats({ weekStart: "2026-11-02", days: WEEK.days.map((d) => day(d.date)), weights: [], unreviewed: 0 });
    expect(empty).toEqual({
      weekStart: "2026-11-02", weekEnd: "2026-11-08", daysLogged: 0, kcal: null, daysOverGoal: null, proteinG: null, waterMl: null,
      weight: null, unreviewed: 0,
    });
  });

  it("con un solo peso en la semana, la primera y la última media son la misma", () => {
    expect(weeklyStats({ ...WEEK, weights: [{ date: "2026-11-04", kg: 82 }] }).weight).toEqual({
      first: 82, last: 82, change: 0, firstDate: "2026-11-04", lastDate: "2026-11-04",
    });
  });
});

describe("loadWeekData", () => {
  it("lee comidas, agua, metas, pesos con los 6 días previos y entradas sin revisar", () => {
    const db = testDb();
    saveGoals(db, { effectiveFrom: "2026-11-01", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" });
    const food = makeFood(db); // 100 kcal y 2 g de proteína por 100 g
    addEntry(db, { date: "2026-11-02", meal: "almuerzo", foodId: food.id, grams: 1000 });
    addEntry(db, { date: "2026-11-08", meal: "cena", foodId: food.id, grams: 500, status: "sin_revisar" });
    addEntry(db, { date: "2026-11-09", meal: "cena", foodId: food.id, grams: 500, status: "sin_revisar" }); // otra semana
    addWater(db, "2026-11-03", 750);
    logWeight(db, "2026-10-26", 84); // fuera de la ventana de la media
    logWeight(db, "2026-10-30", 83);
    logWeight(db, "2026-11-04", 82);
    const data = loadWeekData(db, "2026-11-02");
    expect(data.days.map((d) => [d.date, d.logged, d.kcal, d.proteinG, d.waterMl])).toEqual([
      ["2026-11-02", true, 1000, 20, 0],
      ["2026-11-03", false, 0, 0, 750],
      ["2026-11-04", false, 0, 0, 0],
      ["2026-11-05", false, 0, 0, 0],
      ["2026-11-06", false, 0, 0, 0],
      ["2026-11-07", false, 0, 0, 0],
      ["2026-11-08", true, 500, 10, 0],
    ]);
    expect(data.days[0].goal).toEqual({ kcal: 2000, proteinG: 150, waterMl: 2500 });
    expect(data.weights).toEqual([
      { date: "2026-10-30", kg: 83 },
      { date: "2026-11-04", kg: 82 },
    ]);
    expect(data.unreviewed).toBe(1);
  });

  it("la semana empieza en lunes", () => {
    expect(() => loadWeekData(testDb(), "2026-11-03")).toThrow("La semana empieza en lunes: 2026-11-03");
  });
});

describe("weekly_summaries", () => {
  it("guarda, rehace la misma semana y devuelve la última", () => {
    const db = testDb();
    const previous = { ...WEEK_STATS, weekStart: "2026-10-26", weekEnd: "2026-11-01" };
    saveWeeklySummary(db, { stats: WEEK_STATS, text: "primera", now: new Date("2026-11-09T11:00:00.000Z") });
    saveWeeklySummary(db, { stats: previous, text: null });
    saveWeeklySummary(db, { stats: WEEK_STATS, text: "rehecha", now: new Date("2026-11-09T12:00:00.000Z") });
    expect(db.select().from(weeklySummaries).all()).toHaveLength(2);
    expect(latestWeeklySummary(db)).toEqual({ weekStart: "2026-11-02", stats: WEEK_STATS, text: "rehecha", createdAt: "2026-11-09T12:00:00.000Z" });
  });

  it("unos números que no validan no se guardan, y unos rotos en la base cuentan como ninguno", () => {
    const db = testDb();
    expect(() => saveWeeklySummary(db, { stats: { ...WEEK_STATS, daysLogged: 9 }, text: null })).toThrow();
    db.insert(weeklySummaries).values({ weekStart: "2026-11-02", statsJson: "{roto", text: null }).run();
    expect(latestWeeklySummary(db)).toBeNull();
  });
});
