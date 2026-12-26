import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { llmJobs } from "@/db/schema";
import { addEntry } from "@/diary/entries";
import { claimNextJob, completeJob, createParseJob, failJob, retryJob, scheduleRetry } from "@/llm/jobs";
import { createSuggestJob } from "@/llm/suggest";
import { saveGoals } from "@/profile/service";
import { testDb } from "@/test/db";
import { makeFood, makeSuggestion } from "@/test/factories";
import { getHoyView } from "@/ui/view-models/hoy";
import { addWater } from "@/water/service";

const DAY = "2026-11-10";
const GOALS = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" as const };

describe("getHoyView", () => {
  it("un día vacío sin metas", () => {
    const view = getHoyView(testDb(), DAY);
    expect(view.date).toBe(DAY);
    expect(view.goals).toBeNull();
    expect(view.remaining).toBeNull();
    expect(view.totals).toEqual({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
    expect(view.meals.map((m) => m.meal)).toEqual(["desayuno", "almuerzo", "merienda", "cena", "colacion"]);
    expect(view.meals.every((m) => m.entries.length === 0 && m.jobs.length === 0 && m.kcal === 0)).toBe(true);
    expect(view.hasOpenJobs).toBe(false);
    expect(view.water).toEqual({ totalMl: 0, goalMl: null, lastEntryId: null });
  });

  it("arma el día con metas, entradas mínimas, subtotales y agua", () => {
    const db = testDb();
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-01" });
    const arroz = makeFood(db);
    const empanada = makeFood(db, { name: "Empanada de carne", source: "llm", kcal: 280, proteinG: 11, carbsG: 27, fatG: 14 });
    const a = addEntry(db, { date: DAY, meal: "almuerzo", foodId: arroz.id, grams: 150 });
    const e = addEntry(db, { date: DAY, meal: "cena", foodId: empanada.id, grams: 120, status: "sin_revisar" });
    addWater(db, DAY, 250);
    const last = addWater(db, DAY, 500);

    const view = getHoyView(db, DAY);
    expect(view.goals).toEqual({ kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500 });
    expect(view.totals).toEqual({ kcal: 486, proteinG: 16.2, carbsG: 62.4, fatG: 18.3 });
    expect(view.remaining).toEqual({ over: false, kcal: 1514 });
    const almuerzo = view.meals.find((m) => m.meal === "almuerzo");
    expect(almuerzo).toEqual({
      meal: "almuerzo",
      kcal: 150,
      entries: [{ id: a.id, name: "Arroz hervido", grams: 150, kcal: 150, status: "ok" }],
      jobs: [],
    });
    expect(view.meals.find((m) => m.meal === "cena")?.entries).toEqual([
      { id: e.id, name: "Empanada de carne", grams: 120, kcal: 336, status: "sin_revisar" },
    ]);
    expect(view.water).toEqual({ totalMl: 750, goalMl: 2500, lastEntryId: last.id });
  });

  it("usa la meta que regía ese día", () => {
    const db = testDb();
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-11" });
    expect(getHoyView(db, DAY).goals).toBeNull();
    expect(getHoyView(db, "2026-11-11").goals?.kcal).toBe(2000);
  });
});

describe("getHoyView con textos libres", () => {
  it("los jobs abiertos van en su comida, sin el error, y hasOpenJobs mira los que esperan o corren", () => {
    const db = testDb();
    const pending = createParseJob(db, { text: "2 empanadas", date: DAY, meal: "cena" });
    const failed = createParseJob(db, { text: "algo raro", date: DAY, meal: "almuerzo" });
    failJob(db, failed.id, "detalle interno");
    createParseJob(db, { text: "otro día", date: "2026-11-11", meal: "cena" });

    const view = getHoyView(db, DAY);
    expect(view.meals.find((m) => m.meal === "cena")?.jobs).toEqual([{ id: pending.id, text: "2 empanadas", status: "pending", waiting: false }]);
    expect(view.meals.find((m) => m.meal === "almuerzo")?.jobs).toEqual([{ id: failed.id, text: "algo raro", status: "failed", waiting: false }]);
    expect(view.hasOpenJobs).toBe(true);
  });

  it("un pending con un intento fallado está esperando, y sigue refrescando si su reintento es en menos de un minuto", () => {
    const db = testDb();
    const T0 = new Date("2026-11-10T12:00:00Z");
    const job = createParseJob(db, { text: "2 empanadas", date: DAY, meal: "cena", now: T0 });
    const claimed = claimNextJob(db, T0);
    scheduleRetry(db, claimed!, "token vencido", T0);
    const view = getHoyView(db, DAY, new Date(T0.getTime() + 30_000));
    expect(view.meals.find((m) => m.meal === "cena")?.jobs).toEqual([{ id: job.id, text: "2 empanadas", status: "pending", waiting: true }]);
    expect(view.hasOpenJobs).toBe(true);
  });

  it("un job de más de 10 minutos espera y no refresca la pantalla", () => {
    const db = testDb();
    const T0 = new Date("2026-11-10T12:00:00Z");
    const job = createParseJob(db, { text: "2 empanadas", date: DAY, meal: "cena", now: T0 });
    const view = getHoyView(db, DAY, new Date(T0.getTime() + 11 * 60_000));
    expect(view.meals.find((m) => m.meal === "cena")?.jobs[0]).toMatchObject({ id: job.id, waiting: true });
    expect(view.hasOpenJobs).toBe(false);
  });

  it("un job que corre refresca la pantalla", () => {
    const db = testDb();
    const T0 = new Date("2026-11-10T12:00:00Z");
    createParseJob(db, { text: "2 empanadas", date: DAY, meal: "cena", now: T0 });
    claimNextJob(db, T0);
    const view = getHoyView(db, DAY, new Date(T0.getTime() + 30_000));
    expect(view.meals.find((m) => m.meal === "cena")?.jobs[0]).toMatchObject({ status: "running", waiting: false });
    expect(view.hasOpenJobs).toBe(true);
  });

  it("un running huérfano (el worker no volvió) tiene salida y no refresca la pantalla", () => {
    const db = testDb();
    const T0 = new Date("2026-11-10T12:00:00Z");
    createParseJob(db, { text: "2 empanadas", date: DAY, meal: "cena", now: T0 });
    claimNextJob(db, T0);
    const view = getHoyView(db, DAY, new Date(T0.getTime() + 16 * 60_000));
    expect(view.meals.find((m) => m.meal === "cena")?.jobs[0]).toMatchObject({ status: "running", waiting: true });
    expect(view.hasOpenJobs).toBe(false);
  });

  it("con solo un job fallado, hasOpenJobs es false", () => {
    const db = testDb();
    failJob(db, createParseJob(db, { text: "algo raro", date: DAY, meal: "almuerzo" }).id, "x");
    expect(getHoyView(db, DAY).hasOpenJobs).toBe(false);
  });
});

describe("getHoyView con sugerencias", () => {
  /** Martes 10, 20:00 en Argentina: el DAY de este archivo es hoy y toca la cena. */
  const NOW = new Date("2026-11-10T23:00:00.000Z");

  it("canSuggest: hoy, con metas, con kcal por delante y sin otra sugerencia", () => {
    const db = testDb();
    expect(getHoyView(db, DAY, NOW).canSuggest).toBe(false); // sin metas
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-01" });
    expect(getHoyView(db, DAY, NOW).canSuggest).toBe(true);
    expect(getHoyView(db, "2026-11-09", NOW).canSuggest).toBe(false); // otro día
    const torta = makeFood(db, { name: "Torta", kcal: 500 });
    addEntry(db, { date: DAY, meal: "merienda", foodId: torta.id, grams: 400 }); // 2000 kcal
    expect(getHoyView(db, DAY, NOW).canSuggest).toBe(false);
  });

  it("una sugerencia en curso no es un renglón de una comida: va aparte y refresca la pantalla", () => {
    const db = testDb();
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-01" });
    const job = createSuggestJob(db, { date: DAY, now: NOW });
    const view = getHoyView(db, DAY, NOW);
    expect(view.meals.every((m) => m.jobs.length === 0)).toBe(true);
    expect(view.suggestion).toEqual({ id: job.id, meal: "cena", status: "pending", waiting: false });
    expect(view.hasOpenJobs).toBe(true);
    expect(view.canSuggest).toBe(false);
  });

  it("una sugerencia lista trae las opciones con sus totales, sin ids", () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const job = makeSuggestion(db, { date: DAY, meal: "cena", foodId: banana.id, name: "Banana" });
    const view = getHoyView(db, DAY, NOW);
    expect(view.suggestion).toEqual({
      id: job.id,
      meal: "cena",
      status: "done",
      reason: null,
      remainingKcal: 600,
      options: [{ title: "Algo liviano", kcal: 120, proteinG: 2.4, items: [{ name: "Banana", grams: 120 }] }],
    });
    expect(view.hasOpenJobs).toBe(false);
  });

  it("una sugerencia fallada se ve como fallada, se puede reintentar, y solo en el día de hoy", () => {
    const db = testDb();
    const job = makeSuggestion(db, { date: DAY, foodId: makeFood(db).id });
    failJob(db, job.id, "no validó", NOW);
    expect(getHoyView(db, DAY, NOW).suggestion).toEqual({ id: job.id, meal: "cena", status: "failed", retryable: true });
    expect(getHoyView(db, DAY, new Date("2026-11-11T15:00:00.000Z")).suggestion).toBeNull();
  });

  it("una lista con un resultado que no valida se ve como fallada, pero sin reintento: retryJob no toma un done", () => {
    const db = testDb();
    const job = makeSuggestion(db, { date: DAY, foodId: makeFood(db).id });
    db.update(llmJobs).set({ resultJson: '{"options":"no"}' }).where(eq(llmJobs.id, job.id)).run();
    const view = getHoyView(db, DAY, NOW);
    expect(view.suggestion).toEqual({ id: job.id, meal: "cena", status: "failed", retryable: false });
    expect(view.hasOpenJobs).toBe(false);
    expect(retryJob(db, job.id, NOW)).toBe(false);
  });

  it("la meta cumplida mientras esperaba llega como lista sin opciones, con el motivo", () => {
    const db = testDb();
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-01" });
    const job = createSuggestJob(db, { date: DAY, now: NOW });
    const claimed = claimNextJob(db, NOW);
    completeJob(db, claimed!, { remaining: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 }, options: [], reason: "meta_cumplida" }, NOW);
    expect(getHoyView(db, DAY, NOW).suggestion).toEqual({
      id: job.id, meal: "cena", status: "done", reason: "meta_cumplida", remainingKcal: 0, options: [],
    });
  });

  it("una sugerencia que espera un reintento lejano está en espera y no refresca la pantalla", () => {
    const db = testDb();
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-01" });
    const job = createSuggestJob(db, { date: DAY, now: NOW });
    scheduleRetry(db, claimNextJob(db, NOW)!, "Claude: límite de uso", NOW); // próximo intento en 1 minuto
    const later = new Date(NOW.getTime() + 60_000);
    scheduleRetry(db, claimNextJob(db, later)!, "Claude: límite de uso", later); // y después, en 5
    const view = getHoyView(db, DAY, new Date(NOW.getTime() + 2 * 60_000));
    expect(view.suggestion).toEqual({ id: job.id, meal: "cena", status: "pending", waiting: true });
    expect(view.hasOpenJobs).toBe(false);
  });
});
