import { describe, expect, it } from "vitest";
import { logMeasurement, logWeight } from "@/body/service";
import { addEntry } from "@/diary/entries";
import { claimNextJob, failJob, retryJob, scheduleRetry } from "@/llm/jobs";
import { createWeeklySummaryJob } from "@/llm/weekly-summary";
import { saveGoals } from "@/profile/service";
import { saveWeeklySummary } from "@/summary/weekly-stats";
import { testDb } from "@/test/db";
import { makeBodyProfile, makeFood, makeTdeeHistory, WEEK_STATS } from "@/test/factories";
import { getProgresoView, intakeAverages } from "@/ui/view-models/progreso";

const TODAY = "2026-11-10";

describe("getProgresoView", () => {
  it("arma el peso con la media de 7 días, usando los días previos al rango", () => {
    const db = testDb();
    logWeight(db, "2026-10-01", 90);
    logWeight(db, "2026-10-08", 84);
    logWeight(db, "2026-10-12", 83);
    logWeight(db, "2026-11-10", 82);
    const view = getProgresoView(db, TODAY, 30);
    expect(view.fromDate).toBe("2026-10-12");
    expect(view.weight).toEqual({
      latest: { date: "2026-11-10", kg: 82 },
      avg7: 82,
      change: -1.5,
      points: [
        { date: "2026-10-12", kg: 83, avg7: 83.5 },
        { date: "2026-11-10", kg: 82, avg7: 82 },
      ],
    });
    expect(view.recentWeights).toEqual([
      { date: "2026-11-10", kg: 82 },
      { date: "2026-10-12", kg: 83 },
      { date: "2026-10-08", kg: 84 },
      { date: "2026-10-01", kg: 90 },
    ]);
  });

  it("sin registros en el rango muestra el último peso, sin media", () => {
    const db = testDb();
    logWeight(db, "2026-08-01", 85);
    expect(getProgresoView(db, TODAY, 30).weight).toEqual({
      latest: { date: "2026-08-01", kg: 85 },
      avg7: null,
      change: null,
      points: [],
    });
  });

  it("con 90 días el rango empieza antes", () => {
    expect(getProgresoView(testDb(), TODAY, 90).fromDate).toBe("2026-08-13");
  });

  it("trae el gasto estimado con el resto de la pantalla (H33)", () => {
    expect(getProgresoView(testDb(), TODAY, 30).gasto).toEqual({ status: "sin_perfil" });
    const db = testDb();
    makeBodyProfile(db, { today: TODAY });
    makeTdeeHistory(db, { today: TODAY, kcal: 2400 });
    expect(getProgresoView(db, TODAY, 30).gasto).toMatchObject({ status: "ok", tdee: 2400, adjust: { kind: "proponer" } });
  });

  it("medidas: la última de cada tipo y el cambio contra la anterior, aunque sea de antes del rango", () => {
    const db = testDb();
    logMeasurement(db, { date: "2026-09-05", type: "cintura", value: 95 });
    logMeasurement(db, { date: "2026-10-20", type: "cintura", value: 92 });
    logMeasurement(db, { date: "2026-11-05", type: "cintura", value: 90 });
    logMeasurement(db, { date: "2026-08-05", type: "cadera", value: 104 });
    logMeasurement(db, { date: "2026-11-01", type: "cadera", value: 101.5 });
    logMeasurement(db, { date: "2026-09-01", type: "grasa_pct", value: 20 });
    logMeasurement(db, { date: "2026-11-20", type: "cuello", value: 39 }); // futura: no cuenta
    const view = getProgresoView(db, TODAY, 30);
    expect(view.measurements).toEqual([
      { type: "cintura", latest: { date: "2026-11-05", value: 90 }, change: -2, since: "2026-10-20" },
      { type: "cadera", latest: { date: "2026-11-01", value: 101.5 }, change: -2.5, since: "2026-08-05" },
      { type: "grasa_pct", latest: { date: "2026-09-01", value: 20 }, change: null, since: null },
    ]);
  });

  it("con un solo peso en el rango no hay cambio", () => {
    const db = testDb();
    logWeight(db, "2026-11-10", 82);
    expect(getProgresoView(db, TODAY, 30).weight).toMatchObject({ avg7: 82, change: null });
  });

  it("listados recientes de medidas", () => {
    const db = testDb();
    logMeasurement(db, { date: "2026-10-20", type: "cintura", value: 92 });
    logMeasurement(db, { date: "2026-11-05", type: "cintura", value: 90 });
    logMeasurement(db, { date: "2026-09-01", type: "grasa_pct", value: 20 });
    const view = getProgresoView(db, TODAY, 30);
    expect(view.recentMeasurements.map((m) => [m.date, m.type, m.value])).toEqual([
      ["2026-11-05", "cintura", 90],
      ["2026-10-20", "cintura", 92],
      ["2026-09-01", "grasa_pct", 20],
    ]);
  });
});

describe("intakeAverages: bordes de la ventana", () => {
  it("cuenta el día de hace 7 días y no el de hace 8", () => {
    const db = testDb();
    const arroz = makeFood(db);
    addEntry(db, { date: "2026-11-02", meal: "cena", foodId: arroz.id, grams: 500 });
    addEntry(db, { date: "2026-11-03", meal: "cena", foodId: arroz.id, grams: 100 });
    expect(intakeAverages(db, TODAY)).toEqual({ days: 1, kcal: { value: 100, goal: null }, proteinG: { value: 2, goal: null } });
  });
});

describe("intakeAverages", () => {
  it("promedia los 7 días anteriores a hoy con algo cargado, contra las metas de esos días", () => {
    const db = testDb();
    const arroz = makeFood(db); // 100 kcal y 2 g de proteína cada 100 g
    addEntry(db, { date: "2026-11-02", meal: "cena", foodId: arroz.id, grams: 1000 }); // fuera de la ventana
    addEntry(db, { date: "2026-11-05", meal: "cena", foodId: arroz.id, grams: 100 });
    addEntry(db, { date: "2026-11-09", meal: "cena", foodId: arroz.id, grams: 200 });
    addEntry(db, { date: TODAY, meal: "cena", foodId: arroz.id, grams: 500 }); // hoy no cuenta
    saveGoals(db, { effectiveFrom: "2026-11-01", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" });
    saveGoals(db, { effectiveFrom: "2026-11-06", kcal: 1800, proteinG: 140, carbsG: 180, fatG: 55, waterMl: 2500, source: "manual" });
    expect(intakeAverages(db, TODAY)).toEqual({
      days: 2,
      kcal: { value: 150, goal: 1900 },
      proteinG: { value: 3, goal: 145 },
    });
  });

  it("si algún día con comidas no tenía metas, no compara contra el promedio de los demás", () => {
    const db = testDb();
    const arroz = makeFood(db);
    addEntry(db, { date: "2026-11-05", meal: "cena", foodId: arroz.id, grams: 100 }); // sin metas vigentes
    addEntry(db, { date: "2026-11-09", meal: "cena", foodId: arroz.id, grams: 200 });
    saveGoals(db, { effectiveFrom: "2026-11-06", kcal: 1800, proteinG: 140, carbsG: 180, fatG: 55, waterMl: 2500, source: "manual" });
    expect(intakeAverages(db, TODAY)).toEqual({
      days: 2,
      kcal: { value: 150, goal: null },
      proteinG: { value: 3, goal: null },
    });
  });

  it("sin metas, compara contra nada", () => {
    const db = testDb();
    const arroz = makeFood(db);
    addEntry(db, { date: "2026-11-09", meal: "cena", foodId: arroz.id, grams: 200 });
    expect(intakeAverages(db, TODAY)).toEqual({ days: 1, kcal: { value: 200, goal: null }, proteinG: { value: 4, goal: null } });
  });

  it("sin comidas en la ventana, null", () => {
    expect(intakeAverages(testDb(), TODAY)).toBeNull();
  });
});

describe("Tu semana", () => {
  it("el último resumen, con sus números y el texto", () => {
    const db = testDb();
    saveWeeklySummary(db, { stats: { ...WEEK_STATS, weekStart: "2026-10-26", weekEnd: "2026-11-01" }, text: "la anterior" });
    saveWeeklySummary(db, { stats: WEEK_STATS, text: "Registraste 5 de 7 días." });
    const view = getProgresoView(db, TODAY, 30);
    expect(view.weekly).toEqual({ stats: WEEK_STATS, text: "Registraste 5 de 7 días." });
    expect(view.weeklyFailed).toBeNull();
  });

  it("un resumen que falló del todo se ve, para reintentarlo", () => {
    const db = testDb();
    const job = createWeeklySummaryJob(db, "2026-11-02");
    failJob(db, job.id, "Claude: límite de uso");
    expect(getProgresoView(db, TODAY, 30)).toMatchObject({
      weekly: null,
      weeklyFailed: { jobId: job.id, weekStart: "2026-11-02" },
      weeklyPending: null,
      hasOpenJobs: false,
    });
  });

  it("después de Reintentar, dice que se está armando y la pantalla se refresca sola mientras corre", () => {
    const db = testDb();
    const T0 = new Date("2026-11-10T12:00:00.000Z");
    const job = createWeeklySummaryJob(db, "2026-11-02", T0);
    failJob(db, job.id, "Claude: límite de uso", T0);
    const T1 = new Date(T0.getTime() + 60 * 60_000);
    retryJob(db, job.id, T1);
    expect(getProgresoView(db, TODAY, 30, T1)).toMatchObject({ weeklyFailed: null, weeklyPending: { weekStart: "2026-11-02" }, hasOpenJobs: true });
    claimNextJob(db, T1);
    expect(getProgresoView(db, TODAY, 30, T1)).toMatchObject({ weeklyPending: { weekStart: "2026-11-02" }, hasOpenJobs: true });
  });

  it("un resumen que espera un reintento lejano se sigue armando, sin refrescar la pantalla; uno guardado ya no", () => {
    const db = testDb();
    const T0 = new Date("2026-11-10T12:00:00.000Z");
    createWeeklySummaryJob(db, "2026-11-02", T0);
    const later = new Date(T0.getTime() + 2 * 60_000);
    scheduleRetry(db, claimNextJob(db, T0)!, "Claude: límite de uso", T0);
    scheduleRetry(db, claimNextJob(db, new Date(T0.getTime() + 60_000))!, "Claude: límite de uso", new Date(T0.getTime() + 60_000));
    expect(getProgresoView(db, TODAY, 30, later)).toMatchObject({ weeklyPending: { weekStart: "2026-11-02" }, hasOpenJobs: false });
    saveWeeklySummary(db, { stats: WEEK_STATS, text: null });
    expect(getProgresoView(db, TODAY, 30, later)).toMatchObject({ weeklyPending: null, hasOpenJobs: false });
  });
});
