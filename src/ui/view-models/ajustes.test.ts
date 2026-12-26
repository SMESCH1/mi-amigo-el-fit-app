import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { addEntry } from "@/diary/entries";
import { saveMealFromDay } from "@/diary/saved-meals";
import { addAlias, addServing, createFood } from "@/foods/repo";
import { claimNextJob, completeJob, createParseJob, failJob } from "@/llm/jobs";
import { setReminderEnabled } from "@/push/reminders";
import { testDb } from "@/test/db";
import { writeHeartbeat } from "@/worker/heartbeat";
import { makeFood, makePushSubscription } from "@/test/factories";
import { getAjustesView, getOwnFoodView, getSavedMealView, listLearnedAliasRows, listOwnFoodRows } from "@/ui/view-models/ajustes";

const NO_BEAT = path.join(os.tmpdir(), "no-existe-latido.json");
const ARROZ_UNLU = { name: "Arroz blanco", source: "argenfoods", sourceRef: "A1", kcal: 130, proteinG: 2.5, carbsG: 28, fatG: 0.5 } as const;

describe("getAjustesView", () => {
  it("cuenta alimentos propios y comidas guardadas, y lee el último backup", () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur" });
    createFood(db, ARROZ_UNLU);
    addEntry(db, { date: "2026-11-09", meal: "desayuno", foodId: yogur.id, grams: 200 });
    saveMealFromDay(db, { name: "Desayuno", date: "2026-11-09", meal: "desayuno" });
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-ajustes-"));
    try {
      writeFileSync(path.join(dir, "fit-20261108.db"), "");
      expect(getAjustesView(db, "2026-11-10", dir, NO_BEAT)).toEqual({
        ownFoods: 1,
        savedMeals: 1,
        learnedAliases: 0,
        backup: { status: "ok", date: "2026-11-08", ageDays: 2 },
        worker: { heartbeat: null, tokenExpiresInDays: null, lastDoneAt: null, failed: 0, open: 0 },
        avisos: expect.objectContaining({ devices: 0 }),
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("cuenta y lista los nombres aprendidos de ARGENFOODS, sin los de los alimentos propios (plan 9, H13)", () => {
    const db = testDb();
    const arroz = createFood(db, ARROZ_UNLU);
    const yogur = makeFood(db, { name: "Yogur" });
    addAlias(db, arroz.id, "arrocito");
    addAlias(db, yogur.id, "postre");
    expect(getAjustesView(db, "2026-11-10", path.join(os.tmpdir(), "no-existe-fit"), NO_BEAT).learnedAliases).toBe(1);
    expect(listLearnedAliasRows(db)).toEqual([{ foodId: arroz.id, foodName: "Arroz blanco", alias: "arrocito" }]);
  });

  it("avisos: los interruptores con sus valores y cuántos equipos hay, sin los endpoints", () => {
    const db = testDb();
    makePushSubscription(db);
    setReminderEnabled(db, "cena", false);
    expect(getAjustesView(db, "2026-11-10", path.join(os.tmpdir(), "no-existe-fit"), NO_BEAT).avisos).toEqual({
      devices: 1,
      reminders: [
        { kind: "almuerzo", label: "Almuerzo sin registrar", detail: "A las 15:00, si no cargaste el almuerzo", enabled: true },
        { kind: "cena", label: "Cena sin registrar", detail: "A las 22:30, si no cargaste la cena", enabled: false },
        { kind: "agua", label: "Agua", detail: "A las 18:00, si vas por debajo de la mitad de la meta", enabled: true },
        { kind: "peso", label: "Pesarse", detail: "A las 9:00, si tu último peso tiene más de 3 días", enabled: false },
        { kind: "resumen", label: "Resumen semanal listo", detail: "Los lunes, cuando está listo", enabled: true },
      ],
    });
  });

  it("sin carpeta de backups, none", () => {
    expect(getAjustesView(testDb(), "2026-11-10", path.join(os.tmpdir(), "no-existe-fit"), NO_BEAT).backup).toEqual({ status: "none" });
  });

  it("si la carpeta no se puede leer, unreadable: no es lo mismo que no tener backups", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-ajustes-"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // Un archivo donde iría la carpeta: readdir falla con ENOTDIR, como fallaría con EACCES.
      const notADir = path.join(dir, "backups");
      writeFileSync(notADir, "");
      expect(getAjustesView(testDb(), "2026-11-10", notADir, NO_BEAT).backup).toEqual({ status: "unreadable" });
      expect(error).toHaveBeenCalledOnce();
    } finally {
      error.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("alimentos propios", () => {
  it("listOwnFoodRows: filas como las de la búsqueda", () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur" });
    createFood(db, ARROZ_UNLU);
    expect(listOwnFoodRows(db)).toEqual([{ id: yogur.id, name: "Yogur", brand: null, kcal: 100, source: "custom", verified: true }]);
  });

  it("getOwnFoodView trae porciones, otros nombres y uso", () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur", defaultServingG: 200 });
    const pote = addServing(db, yogur.id, "Pote", 190);
    addAlias(db, yogur.id, "postre");
    addEntry(db, { date: "2026-11-10", meal: "cena", foodId: yogur.id, grams: 100 });
    expect(getOwnFoodView(db, yogur.id)).toEqual({
      id: yogur.id,
      name: "Yogur",
      brand: null,
      per100g: { kcal: 100, proteinG: 2, carbsG: 20, fatG: 1 },
      defaultServingG: 200,
      source: "custom",
      verified: true,
      servings: [{ id: pote.id, label: "Pote", grams: 190 }],
      aliases: ["postre"],
      usage: { entries: 1, savedMeals: 0 },
    });
  });

  it("getOwnFoodView: null para los de ARGENFOODS y los que no existen", () => {
    const db = testDb();
    expect(getOwnFoodView(db, createFood(db, ARROZ_UNLU).id)).toBeNull();
    expect(getOwnFoodView(db, 999)).toBeNull();
  });
});

describe("getSavedMealView", () => {
  it("trae la comida con sus ítems, o null", () => {
    const db = testDb();
    const avena = makeFood(db, { name: "Avena" });
    addEntry(db, { date: "2026-11-09", meal: "desayuno", foodId: avena.id, grams: 40 });
    const saved = saveMealFromDay(db, { name: "Desayuno", date: "2026-11-09", meal: "desayuno" });
    expect(getSavedMealView(db, saved.id)).toEqual({ id: saved.id, name: "Desayuno", items: [{ name: "Avena", grams: 40 }] });
    expect(getSavedMealView(db, 999)).toBeNull();
  });
});

describe("estado del worker", () => {
  it("lee el latido y calcula cuánto falta para que venza el token", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-ajustes-"));
    try {
      const file = path.join(dir, "worker-heartbeat.json");
      const now = new Date("2026-11-12T15:00:00.000Z");
      writeHeartbeat(file, { at: "2026-11-12T14:57:00.000Z", provider: "claude-cli", model: "claude-sonnet-5-5", claudeVersion: "2.1.285", tokenIssued: "2025-12-07" });
      const view = getAjustesView(testDb(), "2026-11-12", path.join(dir, "backups"), file, now);
      expect(view.worker.heartbeat).toEqual({ at: "2026-11-12T14:57:00.000Z", minutesAgo: 3, model: "claude-sonnet-5-5", claudeVersion: "2.1.285" });
      expect(view.worker.tokenExpiresInDays).toBe(25);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("cuenta los jobs reales: el último hecho, los fallados y los abiertos", () => {
    const db = testDb();
    const T0 = new Date("2026-11-12T12:00:00.000Z");
    const done = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    const claimed = claimNextJob(db, T0);
    expect(claimed?.id).toBe(done.id);
    completeJob(db, claimed!, { items: [] }, new Date("2026-11-12T12:05:00.000Z"));
    failJob(db, createParseJob(db, { text: "dos", date: "2026-11-12", meal: "cena", now: T0 }).id, "x", T0);
    createParseJob(db, { text: "tres", date: "2026-11-12", meal: "cena", now: T0 });
    expect(getAjustesView(db, "2026-11-12", path.join(os.tmpdir(), "no-existe-fit"), NO_BEAT, T0).worker).toMatchObject({
      lastDoneAt: "2026-11-12T12:05:00.000Z",
      failed: 1,
      open: 1,
    });
  });

  it("con un tokenIssued inválido, tokenExpiresInDays es null", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-ajustes-"));
    try {
      const file = path.join(dir, "worker-heartbeat.json");
      writeHeartbeat(file, { at: "2026-11-12T14:57:00.000Z", provider: "claude-cli", model: "claude-sonnet-5-5", claudeVersion: "2.1.285", tokenIssued: "ayer" });
      const view = getAjustesView(testDb(), "2026-11-12", path.join(dir, "backups"), file, new Date("2026-11-12T15:00:00.000Z"));
      expect(view.worker.heartbeat).not.toBeNull();
      expect(view.worker.tokenExpiresInDays).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sin latido, heartbeat es null", () => {
    expect(getAjustesView(testDb(), "2026-11-12", NO_BEAT, NO_BEAT).worker.heartbeat).toBeNull();
  });
});
