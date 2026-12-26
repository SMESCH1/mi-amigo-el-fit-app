import { describe, expect, it } from "vitest";
import {
  addEntry, changeEntryFood, confirmEntry, copyMeal, countUnreviewed, dailyTotals, dayTotals, deleteEntry, getEntry, listDay,
  updateEntryGrams,
} from "@/diary/entries";
import type { EntryStatus, Meal } from "@/db/schema";
import { getFood, updateFood } from "@/foods/repo";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

const NOW = "2026-11-10T12:00:00.000Z";

describe("addEntry", () => {
  it("copia los macros del alimento y cuenta el uso", () => {
    const db = testDb();
    const arroz = makeFood(db);
    const entry = addEntry(db, { date: "2026-11-10", meal: "almuerzo", foodId: arroz.id, grams: 150, now: NOW });
    expect(entry).toMatchObject({ grams: 150, kcal: 150, proteinG: 3, carbsG: 30, fatG: 1.5, status: "ok" });
    expect(getFood(db, arroz.id)).toMatchObject({ useCount: 1, lastUsedAt: NOW });
  });

  it("no cambia el historial si después se corrige el alimento", () => {
    const db = testDb();
    const arroz = makeFood(db);
    addEntry(db, { date: "2026-11-10", meal: "almuerzo", foodId: arroz.id, grams: 100 });
    updateFood(db, arroz.id, { kcal: 200 });
    expect(listDay(db, "2026-11-10")[0]?.kcal).toBe(100);
  });

  it("rechaza gramos no positivos, fechas inválidas y alimentos inexistentes", () => {
    const db = testDb();
    const arroz = makeFood(db);
    expect(() => addEntry(db, { date: "2026-11-10", meal: "cena", foodId: arroz.id, grams: 0 })).toThrow(
      "Los gramos tienen que ser mayores que cero",
    );
    expect(() => addEntry(db, { date: "10/11", meal: "cena", foodId: arroz.id, grams: 10 })).toThrow("Fecha inválida");
    expect(() => addEntry(db, { date: "2026-11-10", meal: "cena", foodId: 999, grams: 10 })).toThrow(
      "Alimento 999 inexistente",
    );
  });

  it("rechaza estados inválidos y más de 5000 g", () => {
    const db = testDb();
    const arroz = makeFood(db);
    expect(() =>
      addEntry(db, { date: "2026-11-10", meal: "cena", foodId: arroz.id, grams: 10, status: "x" as EntryStatus }),
    ).toThrow("Estado inválido: x");
    expect(() => addEntry(db, { date: "2026-11-10", meal: "cena", foodId: arroz.id, grams: 5001 })).toThrow(
      "Una entrada no puede superar los 5000 g",
    );
    expect(() => listDay(db, "hoy")).toThrow("Fecha inválida");
    expect(() => dayTotals(db, "hoy")).toThrow("Fecha inválida");
  });

  it("una entrada sin revisar no verifica la estimación; una en ok sí", () => {
    const db = testDb();
    const empanada = makeFood(db, { name: "Empanada", source: "llm" });
    addEntry(db, { date: "2026-11-10", meal: "cena", foodId: empanada.id, grams: 120, status: "sin_revisar" });
    expect(getFood(db, empanada.id)?.verified).toBe(false);
    addEntry(db, { date: "2026-11-10", meal: "cena", foodId: empanada.id, grams: 120 });
    expect(getFood(db, empanada.id)?.verified).toBe(true);
  });
});

describe("listDay", () => {
  it("ordena por comida y después por orden de carga, con el nombre del alimento", () => {
    const db = testDb();
    const a = makeFood(db, { name: "Avena" });
    const b = makeFood(db, { name: "Banana" });
    addEntry(db, { date: "2026-11-10", meal: "cena", foodId: a.id, grams: 50 });
    addEntry(db, { date: "2026-11-10", meal: "desayuno", foodId: b.id, grams: 100 });
    addEntry(db, { date: "2026-11-10", meal: "desayuno", foodId: a.id, grams: 40 });
    addEntry(db, { date: "2026-11-11", meal: "desayuno", foodId: a.id, grams: 40 });
    expect(listDay(db, "2026-11-10").map((e) => [e.meal, e.foodName])).toEqual([
      ["desayuno", "Banana"],
      ["desayuno", "Avena"],
      ["cena", "Avena"],
    ]);
  });
});

describe("revisión y edición", () => {
  it("confirmEntry deja la entrada en ok y verifica la estimación", () => {
    const db = testDb();
    const empanada = makeFood(db, { name: "Empanada", source: "llm" });
    const e = addEntry(db, { date: "2026-11-10", meal: "cena", foodId: empanada.id, grams: 120, status: "sin_revisar" });
    expect(confirmEntry(db, e.id).status).toBe("ok");
    expect(getFood(db, empanada.id)?.verified).toBe(true);
  });

  it("updateEntryGrams recalcula con el alimento actual y deja la entrada en ok", () => {
    const db = testDb();
    const arroz = makeFood(db);
    const e = addEntry(db, { date: "2026-11-10", meal: "almuerzo", foodId: arroz.id, grams: 100, status: "sin_revisar" });
    updateFood(db, arroz.id, { kcal: 120 });
    expect(updateEntryGrams(db, e.id, 200)).toMatchObject({ grams: 200, kcal: 240, status: "ok" });
    expect(() => updateEntryGrams(db, e.id, -5)).toThrow("Los gramos tienen que ser mayores que cero");
  });

  it("changeEntryFood cambia el alimento, conserva los gramos y deja la entrada en ok", () => {
    const db = testDb();
    const arroz = makeFood(db);
    const fideos = makeFood(db, { name: "Fideos", kcal: 150 });
    const e = addEntry(db, { date: "2026-11-10", meal: "almuerzo", foodId: arroz.id, grams: 200, status: "sin_revisar" });
    expect(changeEntryFood(db, e.id, fideos.id)).toMatchObject({ foodId: fideos.id, grams: 200, kcal: 300, status: "ok" });
  });

  it("deleteEntry borra la entrada", () => {
    const db = testDb();
    const arroz = makeFood(db);
    const e = addEntry(db, { date: "2026-11-10", meal: "almuerzo", foodId: arroz.id, grams: 100 });
    deleteEntry(db, e.id);
    expect(getEntry(db, e.id)).toBeUndefined();
  });
});

describe("dayTotals", () => {
  it("suma por comida y en total", () => {
    const db = testDb();
    const arroz = makeFood(db);
    addEntry(db, { date: "2026-11-10", meal: "almuerzo", foodId: arroz.id, grams: 150 });
    addEntry(db, { date: "2026-11-10", meal: "cena", foodId: arroz.id, grams: 50 });
    const totals = dayTotals(db, "2026-11-10");
    expect(totals.byMeal.almuerzo).toEqual({ kcal: 150, proteinG: 3, carbsG: 30, fatG: 1.5 });
    expect(totals.byMeal.desayuno).toEqual({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
    expect(totals.total).toEqual({ kcal: 200, proteinG: 4, carbsG: 40, fatG: 2 });
  });
});

describe("copyMeal", () => {
  it("copia la misma comida de otro día con los valores actuales", () => {
    const db = testDb();
    const arroz = makeFood(db);
    const avena = makeFood(db, { name: "Avena" });
    addEntry(db, { date: "2026-11-09", meal: "almuerzo", foodId: arroz.id, grams: 150 });
    addEntry(db, { date: "2026-11-09", meal: "desayuno", foodId: avena.id, grams: 40 });
    updateFood(db, arroz.id, { kcal: 110 });
    const copied = copyMeal(db, { fromDate: "2026-11-09", toDate: "2026-11-10", meal: "almuerzo" });
    expect(copied).toHaveLength(1);
    expect(listDay(db, "2026-11-10").map((e) => [e.meal, e.foodName, e.grams, e.kcal])).toEqual([
      ["almuerzo", "Arroz hervido", 150, 165],
    ]);
  });

  it("con toMeal copia a otra comida (plan 9)", () => {
    const db = testDb();
    const arroz = makeFood(db);
    addEntry(db, { date: "2026-11-09", meal: "cena", foodId: arroz.id, grams: 150 });
    copyMeal(db, { fromDate: "2026-11-09", toDate: "2026-11-10", meal: "cena", toMeal: "almuerzo" });
    expect(listDay(db, "2026-11-10").map((e) => [e.meal, e.grams])).toEqual([["almuerzo", 150]]);
    expect(() => copyMeal(db, { fromDate: "2026-11-09", toDate: "2026-11-10", meal: "cena", toMeal: "brunch" as Meal })).toThrow(
      "Comida inválida: brunch",
    );
  });
});

describe("validación y atomicidad", () => {
  it("rechaza una comida inválida y gramos NaN", () => {
    const db = testDb();
    const arroz = makeFood(db);
    expect(() => addEntry(db, { date: "2026-11-10", meal: "brunch" as Meal, foodId: arroz.id, grams: 100 })).toThrow("Comida inválida: brunch");
    expect(() => addEntry(db, { date: "2026-11-10", meal: "cena", foodId: arroz.id, grams: Number.NaN })).toThrow("Los gramos tienen que ser mayores que cero");
  });

  it("copyMeal valida las fechas y no copia sobre el mismo día", () => {
    const db = testDb();
    expect(() => copyMeal(db, { fromDate: "ayer", toDate: "2026-11-10", meal: "almuerzo" })).toThrow("Fecha inválida");
    expect(() => copyMeal(db, { fromDate: "2026-11-10", toDate: "2026-11-10", meal: "almuerzo" })).toThrow("No se puede copiar una comida sobre el mismo día");
  });

  it("copyMeal conserva el estado y no verifica estimaciones sin revisar", () => {
    const db = testDb();
    const empanada = makeFood(db, { name: "Empanada", source: "llm" });
    addEntry(db, { date: "2026-11-09", meal: "cena", foodId: empanada.id, grams: 120, status: "sin_revisar" });
    copyMeal(db, { fromDate: "2026-11-09", toDate: "2026-11-10", meal: "cena" });
    expect(listDay(db, "2026-11-10")[0]?.status).toBe("sin_revisar");
    expect(getFood(db, empanada.id)?.verified).toBe(false);
  });

  it("changeEntryFood con el mismo alimento no suma un uso", () => {
    const db = testDb();
    const arroz = makeFood(db);
    const e = addEntry(db, { date: "2026-11-10", meal: "almuerzo", foodId: arroz.id, grams: 100 });
    changeEntryFood(db, e.id, arroz.id, { grams: 150 });
    expect(getFood(db, arroz.id)?.useCount).toBe(1);
  });
});

describe("dailyTotals", () => {
  it("suma kcal y proteína por día, solo los días con entradas dentro del rango", () => {
    const db = testDb();
    const arroz = makeFood(db);
    addEntry(db, { date: "2026-11-01", meal: "almuerzo", foodId: arroz.id, grams: 150 });
    addEntry(db, { date: "2026-11-01", meal: "cena", foodId: arroz.id, grams: 50 });
    addEntry(db, { date: "2026-11-03", meal: "cena", foodId: arroz.id, grams: 100 });
    // El último día del rango cuenta: intakeAverages lo usa con ayer.
    addEntry(db, { date: "2026-11-04", meal: "cena", foodId: arroz.id, grams: 50 });
    addEntry(db, { date: "2026-11-05", meal: "cena", foodId: arroz.id, grams: 100 });
    expect(dailyTotals(db, "2026-11-01", "2026-11-04")).toEqual([
      { date: "2026-11-01", kcal: 200, proteinG: 4 },
      { date: "2026-11-03", kcal: 100, proteinG: 2 },
      { date: "2026-11-04", kcal: 50, proteinG: 1 },
    ]);
  });

  it("valida las fechas", () => {
    expect(() => dailyTotals(testDb(), "2026-13-01", "2026-11-04")).toThrow("Fecha inválida");
  });
});

describe("countUnreviewed", () => {
  it("cuenta las entradas sin revisar entre dos fechas, incluidas", () => {
    const db = testDb();
    const food = makeFood(db);
    addEntry(db, { date: "2026-11-02", meal: "cena", foodId: food.id, grams: 100, status: "sin_revisar" });
    addEntry(db, { date: "2026-11-08", meal: "cena", foodId: food.id, grams: 100, status: "sin_revisar" });
    addEntry(db, { date: "2026-11-08", meal: "cena", foodId: food.id, grams: 100 });
    addEntry(db, { date: "2026-11-09", meal: "cena", foodId: food.id, grams: 100, status: "sin_revisar" });
    expect(countUnreviewed(db, "2026-11-02", "2026-11-08")).toBe(2);
  });
});
