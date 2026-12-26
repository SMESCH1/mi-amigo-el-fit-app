import { beforeEach, describe, expect, it, vi } from "vitest";
import { addEntry, listDay } from "@/diary/entries";
import { getSavedMeal, listSavedMeals, saveMealFromDay } from "@/diary/saved-meals";
import { applySavedMealAction, deleteSavedMealAction, renameSavedMealAction, saveMealAction } from "@/server/actions/saved-meals";
import { makeFood } from "@/test/factories";
import { expectRedirect, form, refreshMock, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;
const DAY = "2026-11-10";

beforeEach(() => {
  resetNextMocks();
});

describe("saveMealAction", () => {
  it("guarda la comida con el nombre recortado y vuelve a Hoy", async () => {
    const db = resetNextMocks();
    const avena = makeFood(db, { name: "Avena" });
    addEntry(db, { date: DAY, meal: "desayuno", foodId: avena.id, grams: 40 });
    const url = await expectRedirect(() => saveMealAction(IDLE, form({ fecha: DAY, comida: "desayuno", name: "  De siempre " })));
    expect(url).toBe(`/?fecha=${DAY}`);
    expect(listSavedMeals(db)).toMatchObject([{ name: "De siempre", items: [{ foodName: "Avena", grams: 40 }] }]);
  });

  it("muestra el error del servicio si hay entradas sin revisar", async () => {
    const db = resetNextMocks();
    const empanada = makeFood(db, { name: "Empanada", source: "llm" });
    addEntry(db, { date: DAY, meal: "cena", foodId: empanada.id, grams: 120, status: "sin_revisar" });
    expect(await saveMealAction(IDLE, form({ fecha: DAY, comida: "cena", name: "Cena" }))).toEqual({
      ok: false,
      error: "Revisá las entradas sin revisar antes de guardar la comida",
    });
  });

  it("rechaza sin identidad", async () => {
    resetNextMocks({ login: null });
    expect(await saveMealAction(IDLE, form({ fecha: DAY, comida: "cena", name: "Cena" }))).toEqual({
      ok: false,
      error: "No autorizado",
    });
  });
});

describe("applySavedMealAction", () => {
  it("carga los ítems en la comida elegida", async () => {
    const db = resetNextMocks();
    const avena = makeFood(db, { name: "Avena" });
    addEntry(db, { date: "2026-11-01", meal: "desayuno", foodId: avena.id, grams: 40 });
    const saved = saveMealFromDay(db, { name: "De siempre", date: "2026-11-01", meal: "desayuno" });
    const url = await expectRedirect(() =>
      applySavedMealAction(IDLE, form({ fecha: DAY, comida: "merienda", savedMealId: String(saved.id) })),
    );
    expect(url).toBe(`/?fecha=${DAY}`);
    expect(listDay(db, DAY)).toMatchObject([{ meal: "merienda", grams: 40, status: "ok" }]);
  });
});

function savedMeal(db: ReturnType<typeof resetNextMocks>) {
  const avena = makeFood(db, { name: "Avena" });
  addEntry(db, { date: "2026-11-09", meal: "desayuno", foodId: avena.id, grams: 40 });
  return saveMealFromDay(db, { name: "Desayuno", date: "2026-11-09", meal: "desayuno" });
}

describe("renameSavedMealAction", () => {
  it("cambia el nombre y refresca", async () => {
    const db = resetNextMocks();
    const saved = savedMeal(db);
    expect(await renameSavedMealAction(IDLE, form({ id: String(saved.id), name: "Desayuno de semana" }))).toEqual({ ok: true });
    expect(getSavedMeal(db, saved.id)?.name).toBe("Desayuno de semana");
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("valida el nombre y avisa si la comida no existe", async () => {
    const db = resetNextMocks();
    const saved = savedMeal(db);
    expect(await renameSavedMealAction(IDLE, form({ id: String(saved.id), name: "  " }))).toMatchObject({ ok: false, error: "Poné un nombre" });
    expect(await renameSavedMealAction(IDLE, form({ id: "999", name: "Otra" }))).toEqual({
      ok: false,
      error: "Comida guardada 999 inexistente",
    });
  });
});

describe("deleteSavedMealAction", () => {
  it("borra y vuelve a la lista", async () => {
    const db = resetNextMocks();
    const saved = savedMeal(db);
    expect(await expectRedirect(() => deleteSavedMealAction(IDLE, form({ id: String(saved.id) })))).toBe("/ajustes/comidas");
    expect(getSavedMeal(db, saved.id)).toBeUndefined();
  });

  it("avisa si ya no existe", async () => {
    expect(await deleteSavedMealAction(IDLE, form({ id: "999" }))).toEqual({ ok: false, error: "Esa comida guardada ya no existe" });
  });
});
