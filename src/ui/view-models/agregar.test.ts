import { describe, expect, it } from "vitest";
import { addEntry } from "@/diary/entries";
import { saveMealFromDay } from "@/diary/saved-meals";
import { addServing } from "@/foods/repo";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";
import {
  getFoodForAdd, listSavedMealOptions, searchFoodHits, servingOptions, suggestFoods,
} from "@/ui/view-models/agregar";

describe("searchFoodHits", () => {
  it("devuelve solo los campos que necesita la lista", () => {
    const db = testDb();
    const arroz = makeFood(db, { name: "Arroz blanco hervido", brand: "Marca", defaultServingG: 150 });
    expect(searchFoodHits(db, "arroz")).toEqual({
      items: [{ id: arroz.id, name: "Arroz blanco hervido", brand: "Marca", kcal: 100, source: "custom", verified: true }],
      partial: false,
      corrected: false,
    });
    expect(searchFoodHits(db, "   ")).toEqual({ items: [], partial: false, corrected: false });
  });

  it("avisa cuando ninguno tiene todas las palabras (plan 10)", () => {
    const db = testDb();
    makeFood(db, { name: "Arroz blanco hervido" });
    expect(searchFoodHits(db, "arroz con tuco")).toMatchObject({ items: [{ name: "Arroz blanco hervido" }], partial: true, corrected: false });
  });

  it("avisa cuando los resultados salen de corregir un error de tipeo (H21)", () => {
    const db = testDb();
    makeFood(db, { name: "Arroz blanco hervido" });
    expect(searchFoodHits(db, "arrox")).toMatchObject({ items: [{ name: "Arroz blanco hervido" }], partial: false, corrected: true });
  });
});

describe("suggestFoods", () => {
  it("separa recientes y frecuentes sin repetir", () => {
    const db = testDb();
    const avena = makeFood(db, { name: "Avena" });
    const banana = makeFood(db, { name: "Banana" });
    const cafe = makeFood(db, { name: "Café" });
    for (let i = 0; i < 3; i++) addEntry(db, { date: "2026-11-01", meal: "desayuno", foodId: avena.id, grams: 40, now: `2026-11-01T0${i}:00:00.000Z` });
    addEntry(db, { date: "2026-11-02", meal: "desayuno", foodId: banana.id, grams: 120, now: "2026-11-02T10:00:00.000Z" });
    addEntry(db, { date: "2026-11-03", meal: "desayuno", foodId: cafe.id, grams: 200, now: "2026-11-03T10:00:00.000Z" });

    const s = suggestFoods(db, 2);
    expect(s.recent.map((f) => f.name)).toEqual(["Café", "Banana"]);
    expect(s.frequent.map((f) => f.name)).toEqual(["Avena"]);
  });
});

describe("servingOptions", () => {
  it("suma la porción por defecto si no está entre las porciones", () => {
    expect(servingOptions(150, [{ label: "1 taza", grams: 200 }])).toEqual([
      { label: "Porción", grams: 150 },
      { label: "1 taza", grams: 200 },
    ]);
    expect(servingOptions(200, [{ label: "1 taza", grams: 200 }])).toEqual([{ label: "1 taza", grams: 200 }]);
    expect(servingOptions(null, [])).toEqual([]);
  });
});

describe("getFoodForAdd", () => {
  it("trae el alimento con sus valores por 100 g y sus porciones", () => {
    const db = testDb();
    const arroz = makeFood(db, { defaultServingG: 150 });
    addServing(db, arroz.id, "1 taza", 180);
    expect(getFoodForAdd(db, arroz.id)).toEqual({
      id: arroz.id,
      name: "Arroz hervido",
      brand: null,
      per100g: { kcal: 100, proteinG: 2, carbsG: 20, fatG: 1 },
      defaultGrams: 150,
      servings: [{ label: "Porción", grams: 150 }, { label: "1 taza", grams: 180 }],
    });
    expect(getFoodForAdd(db, 999)).toBeNull();
  });

  it("sin porción por defecto propone 100 g", () => {
    const db = testDb();
    const arroz = makeFood(db);
    expect(getFoodForAdd(db, arroz.id)?.defaultGrams).toBe(100);
  });
});

describe("listSavedMealOptions", () => {
  it("lista las comidas guardadas con sus ítems", () => {
    const db = testDb();
    const avena = makeFood(db, { name: "Avena" });
    addEntry(db, { date: "2026-11-10", meal: "desayuno", foodId: avena.id, grams: 40 });
    const saved = saveMealFromDay(db, { name: "Desayuno de siempre", date: "2026-11-10", meal: "desayuno" });
    expect(listSavedMealOptions(db)).toEqual([
      { id: saved.id, name: "Desayuno de siempre", items: [{ name: "Avena", grams: 40 }] },
    ]);
  });
});
