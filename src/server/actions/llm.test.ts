import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { llmJobs } from "@/db/schema";
import { claimNextJob, createParseJob, failJob, MAX_OPEN_TEXTS } from "@/llm/jobs";
import { listDay } from "@/diary/entries";
import { todayAR } from "@/lib/dates";
import { defaultLabelsDir, labelImagePath } from "@/llm/label-images";
import { createLabelJob } from "@/llm/label-job";
import { createSuggestJob } from "@/llm/suggest";
import { createWeeklySummaryJob } from "@/llm/weekly-summary";
import { saveGoals } from "@/profile/service";
import {
  applySuggestionAction, createParseJobAction, createSuggestJobAction, discardJobAction, discardSuggestionAction, retryJobAction,
} from "@/server/actions/llm";
import { fakeJpeg, makeFood, makeSuggestion } from "@/test/factories";
import { expectRedirect, form, refreshMock, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;
const DAY = "2026-11-12";

beforeEach(() => {
  resetNextMocks();
});

describe("createParseJobAction", () => {
  it("crea el job y vuelve a Hoy en esa fecha", async () => {
    const db = resetNextMocks();
    expect(await expectRedirect(() => createParseJobAction(IDLE, form({ fecha: DAY, comida: "cena", texto: "2 empanadas de carne" })))).toBe(`/?fecha=${DAY}`);
    expect(db.select().from(llmJobs).get()).toMatchObject({ inputText: "2 empanadas de carne", date: DAY, meal: "cena", status: "pending" });
  });

  it("nunca toma el estado ni los intentos del formulario", async () => {
    const db = resetNextMocks();
    await expectRedirect(() => createParseJobAction(IDLE, form({ fecha: DAY, comida: "cena", texto: "pan", status: "done", attempts: "9" })));
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("valida el texto", async () => {
    expect(await createParseJobAction(IDLE, form({ fecha: DAY, comida: "cena", texto: " " }))).toMatchObject({ ok: false, error: "Escribí qué comiste" });
  });

  it("con muchos textos esperando, lo dice y no crea otro", async () => {
    const db = resetNextMocks();
    for (let i = 0; i < MAX_OPEN_TEXTS; i++) createParseJob(db, { text: `texto ${i}`, date: DAY, meal: "cena" });
    expect(await createParseJobAction(IDLE, form({ fecha: DAY, comida: "cena", texto: "pan" }))).toEqual({
      ok: false,
      error: "Hay muchos textos esperando. Probá en un rato.",
    });
    expect(db.select().from(llmJobs).all()).toHaveLength(MAX_OPEN_TEXTS);
  });

  it("un atajo carga al instante, en ok y sin crear el job (plan 9)", async () => {
    const db = resetNextMocks();
    makeFood(db, { name: "Yogur de la casa", defaultServingG: 200 });
    expect(await expectRedirect(() => createParseJobAction(IDLE, form({ fecha: DAY, comida: "merienda", texto: "Yogur de la casa" })))).toBe(
      `/?fecha=${DAY}`,
    );
    expect(listDay(db, DAY)).toMatchObject([{ meal: "merienda", foodName: "Yogur de la casa", grams: 200, status: "ok" }]);
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });

  it("lo mismo que ayer sin nada ayer lo dice y no crea el job", async () => {
    const db = resetNextMocks();
    expect(await createParseJobAction(IDLE, form({ fecha: DAY, comida: "cena", texto: "lo mismo que ayer" }))).toEqual({
      ok: false,
      error: "No hay nada en la cena de ayer",
    });
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });
});

describe("reintentar y descartar", () => {
  it("reintentar un job fallado lo vuelve a la cola y refresca", async () => {
    const db = resetNextMocks();
    const job = createParseJob(db, { text: "pan", date: DAY, meal: "cena" });
    failJob(db, job.id, "no validó");
    expect(await retryJobAction(IDLE, form({ id: String(job.id) }))).toEqual({ ok: true });
    expect(db.select().from(llmJobs).get()?.status).toBe("pending");
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("descartar borra un job fallado o pendiente y refresca; uno que corre no se toca", async () => {
    const db = resetNextMocks();
    const job = createParseJob(db, { text: "pan", date: DAY, meal: "cena" });
    expect(await discardJobAction(IDLE, form({ id: String(job.id) }))).toEqual({ ok: true });
    expect(db.select().from(llmJobs).all()).toEqual([]);
    expect(refreshMock).toHaveBeenCalledOnce();

    const failed = createParseJob(db, { text: "pan", date: DAY, meal: "cena" });
    failJob(db, failed.id, "x");
    expect(await discardJobAction(IDLE, form({ id: String(failed.id) }))).toEqual({ ok: true });
    expect(db.select().from(llmJobs).all()).toEqual([]);

    refreshMock.mockClear();
    createParseJob(db, { text: "pan", date: DAY, meal: "cena" });
    const running = claimNextJob(db);
    expect(await discardJobAction(IDLE, form({ id: String(running?.id) }))).toEqual({ ok: false, error: "Ese texto ya no está para descartar" });
    expect(db.select().from(llmJobs).all()).toHaveLength(1);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("descartar no toca un resumen semanal pendiente ni una sugerencia: solo textos", async () => {
    const db = resetNextMocks();
    const weekly = createWeeklySummaryJob(db, "2026-11-02");
    expect(await discardJobAction(IDLE, form({ id: String(weekly.id) }))).toEqual({ ok: false, error: "Ese texto ya no está para descartar" });
    const suggestion = makeSuggestion(db, { date: DAY, foodId: makeFood(db).id });
    expect(await discardJobAction(IDLE, form({ id: String(suggestion.id) }))).toEqual({ ok: false, error: "Ese texto ya no está para descartar" });
    expect(db.select().from(llmJobs).all()).toHaveLength(2);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("descartar una etiqueta borra también su foto", async () => {
    const db = resetNextMocks();
    const root = mkdtempSync(path.join(os.tmpdir(), "fit-descartar-etiqueta-"));
    try {
      vi.stubEnv("DATABASE_PATH", path.join(root, "fit.db"));
      const job = createLabelJob(db, defaultLabelsDir(), { image: fakeJpeg(2000), context: { codigo: null, fecha: null, comida: null } });
      expect(existsSync(labelImagePath(defaultLabelsDir(), job.id))).toBe(true);
      expect(await discardJobAction(IDLE, form({ id: String(job.id) }))).toEqual({ ok: true });
      expect(db.select().from(llmJobs).all()).toEqual([]);
      expect(existsSync(labelImagePath(defaultLabelsDir(), job.id))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("descartar o reintentar con un id inválido da el error de validación", async () => {
    const db = resetNextMocks();
    createParseJob(db, { text: "pan", date: DAY, meal: "cena" });
    expect(await discardJobAction(IDLE, form({ id: "abc" }))).toMatchObject({ ok: false, error: "Id inválido" });
    expect(await retryJobAction(IDLE, form({ id: "abc" }))).toMatchObject({ ok: false, error: "Id inválido" });
    expect(db.select().from(llmJobs).all()).toHaveLength(1);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("reintentar uno que no está fallado avisa y no refresca", async () => {
    const db = resetNextMocks();
    const job = createParseJob(db, { text: "pan", date: DAY, meal: "cena" });
    expect(await retryJobAction(IDLE, form({ id: String(job.id) }))).toEqual({ ok: false, error: "Eso ya no está para reintentar" });
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

describe("sugerencias", () => {
  const GOALS = { effectiveFrom: "2026-01-01", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" as const };

  it("¿Qué como? crea la sugerencia de hoy y refresca; sin metas lo dice", async () => {
    const db = resetNextMocks();
    const today = todayAR();
    expect(await createSuggestJobAction(IDLE, form({ fecha: today }))).toEqual({ ok: false, error: "Definí tus metas para pedir sugerencias" });
    saveGoals(db, GOALS);
    // La comida y el estado los pone el servidor: lo que mande el formulario no cuenta.
    expect(await createSuggestJobAction(IDLE, form({ fecha: today, comida: "desayuno", status: "done" }))).toEqual({ ok: true });
    expect(db.select().from(llmJobs).get()).toMatchObject({ kind: "suggest", date: today, status: "pending" });
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("Cargar suma las entradas en ok y borra la sugerencia; una opción que no existe avisa", async () => {
    const db = resetNextMocks();
    const banana = makeFood(db, { name: "Banana" });
    const job = makeSuggestion(db, { date: DAY, meal: "cena", foodId: banana.id, name: "Banana" });
    expect(await applySuggestionAction(IDLE, form({ id: String(job.id), opcion: "1" }))).toEqual({ ok: false, error: "Esa opción no existe" });
    expect(await applySuggestionAction(IDLE, form({ id: String(job.id), opcion: "0" }))).toEqual({ ok: true });
    expect(listDay(db, DAY)).toMatchObject([{ foodId: banana.id, grams: 120, meal: "cena", status: "ok" }]);
    expect(db.select().from(llmJobs).all()).toEqual([]);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("Cargar nunca toma el alimento ni los gramos del formulario", async () => {
    const db = resetNextMocks();
    const banana = makeFood(db, { name: "Banana" });
    const otro = makeFood(db, { name: "Otro" });
    const job = makeSuggestion(db, { date: DAY, foodId: banana.id });
    await applySuggestionAction(IDLE, form({ id: String(job.id), opcion: "0", foodId: String(otro.id), grams: "5000" }));
    expect(listDay(db, DAY)).toMatchObject([{ foodId: banana.id, grams: 120 }]);
  });

  it("Descartar borra la sugerencia; la segunda vez avisa", async () => {
    const db = resetNextMocks();
    const job = makeSuggestion(db, { date: DAY, foodId: makeFood(db).id });
    expect(await discardSuggestionAction(IDLE, form({ id: String(job.id) }))).toEqual({ ok: true });
    expect(await discardSuggestionAction(IDLE, form({ id: String(job.id) }))).toEqual({ ok: false, error: "Esas opciones ya no están" });
  });

  it("Descartar una que el worker ya tomó pide esperar, no dice que ya no está", async () => {
    const db = resetNextMocks();
    saveGoals(db, GOALS);
    createSuggestJob(db, { date: todayAR() });
    const running = claimNextJob(db);
    if (!running) throw new Error("no se tomó el job");
    expect(await discardSuggestionAction(IDLE, form({ id: String(running.id) }))).toEqual({
      ok: false,
      error: "Claude ya está armando las opciones: esperá a que terminen",
    });
    expect(db.select().from(llmJobs).get()?.status).toBe("running");
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
