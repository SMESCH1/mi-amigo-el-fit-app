import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { savedMealItems, type Meal } from "@/db/schema";
import { addEntry, listDay } from "@/diary/entries";
import { applySavedMeal, deleteSavedMeal, listSavedMeals, renameSavedMeal, saveMealFromDay } from "@/diary/saved-meals";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

function seedBreakfast() {
  const db = testDb();
  const avena = makeFood(db, { name: "Avena" });
  const banana = makeFood(db, { name: "Banana" });
  addEntry(db, { date: "2026-11-10", meal: "desayuno", foodId: avena.id, grams: 40 });
  addEntry(db, { date: "2026-11-10", meal: "desayuno", foodId: banana.id, grams: 120 });
  return { db, avena, banana };
}

describe("orden de las comidas guardadas", () => {
  it("ordena en castellano: sin distinguir mayúsculas, con la ñ después de la n", () => {
    const { db } = seedBreakfast();
    for (const name of ["Ñoquis del 29", "almuerzo liviano", "Merienda", "Nada"]) {
      saveMealFromDay(db, { name, date: "2026-11-10", meal: "desayuno" });
    }
    expect(listSavedMeals(db).map((m) => m.name)).toEqual(["almuerzo liviano", "Merienda", "Nada", "Ñoquis del 29"]);
  });
});

describe("comidas guardadas", () => {
  it("guarda una comida del día con sus ítems", () => {
    const { db, avena, banana } = seedBreakfast();
    const saved = saveMealFromDay(db, { name: " Desayuno de siempre ", date: "2026-11-10", meal: "desayuno" });
    expect(saved).toMatchObject({
      name: "Desayuno de siempre",
      items: [
        { foodId: avena.id, grams: 40, foodName: "Avena" },
        { foodId: banana.id, grams: 120, foodName: "Banana" },
      ],
    });
    expect(listSavedMeals(db).map((m) => m.name)).toEqual(["Desayuno de siempre"]);
  });

  it("la aplica en otro día y otra comida", () => {
    const { db } = seedBreakfast();
    const saved = saveMealFromDay(db, { name: "Desayuno", date: "2026-11-10", meal: "desayuno" });
    const created = applySavedMeal(db, { savedMealId: saved.id, date: "2026-11-11", meal: "merienda" });
    expect(created).toHaveLength(2);
    expect(listDay(db, "2026-11-11").map((e) => [e.meal, e.foodName, e.grams])).toEqual([
      ["merienda", "Avena", 40],
      ["merienda", "Banana", 120],
    ]);
  });

  it("rechaza nombre vacío, comida vacía y comida guardada inexistente", () => {
    const { db } = seedBreakfast();
    expect(() => saveMealFromDay(db, { name: "  ", date: "2026-11-10", meal: "desayuno" })).toThrow(
      "La comida guardada necesita un nombre",
    );
    expect(() => saveMealFromDay(db, { name: "Cena", date: "2026-11-10", meal: "cena" })).toThrow(
      "No hay nada cargado en esa comida",
    );
    expect(() => applySavedMeal(db, { savedMealId: 999, date: "2026-11-11", meal: "cena" })).toThrow(
      "Comida guardada 999 inexistente",
    );
  });

  it("al borrarla se borran sus ítems", () => {
    const { db } = seedBreakfast();
    const saved = saveMealFromDay(db, { name: "Desayuno", date: "2026-11-10", meal: "desayuno" });
    deleteSavedMeal(db, saved.id);
    expect(listSavedMeals(db)).toEqual([]);
    expect(db.get<{ n: number }>(sql`SELECT count(*) AS n FROM saved_meal_items`)?.n).toBe(0);
  });

  it("aplicar una comida guardada es atómico", () => {
    const { db, avena } = seedBreakfast();
    const saved = saveMealFromDay(db, { name: "Desayuno", date: "2026-11-10", meal: "desayuno" });
    db.insert(savedMealItems).values({ savedMealId: saved.id, foodId: avena.id, grams: 0 }).run();
    expect(() => applySavedMeal(db, { savedMealId: saved.id, date: "2026-11-11", meal: "desayuno" })).toThrow(
      "Los gramos tienen que ser mayores que cero",
    );
    expect(listDay(db, "2026-11-11")).toEqual([]);
  });

  it("no guarda una comida con entradas sin revisar", () => {
    const { db } = seedBreakfast();
    const empanada = makeFood(db, { name: "Empanada", source: "llm" });
    addEntry(db, { date: "2026-11-10", meal: "desayuno", foodId: empanada.id, grams: 100, status: "sin_revisar" });
    expect(() => saveMealFromDay(db, { name: "X", date: "2026-11-10", meal: "desayuno" })).toThrow(
      "Revisá las entradas sin revisar antes de guardar la comida",
    );
  });

  it("valida fecha y comida al guardar y al aplicar", () => {
    const { db } = seedBreakfast();
    expect(() => saveMealFromDay(db, { name: "X", date: "hoy", meal: "desayuno" })).toThrow("Fecha inválida");
    const saved = saveMealFromDay(db, { name: "Desayuno", date: "2026-11-10", meal: "desayuno" });
    expect(() => applySavedMeal(db, { savedMealId: saved.id, date: "2026-11-11", meal: "brunch" as Meal })).toThrow("Comida inválida");
  });
});

describe("renameSavedMeal", () => {
  it("cambia el nombre, recortado", () => {
    const db = testDb();
    const avena = makeFood(db, { name: "Avena" });
    addEntry(db, { date: "2026-11-01", meal: "desayuno", foodId: avena.id, grams: 40 });
    const saved = saveMealFromDay(db, { name: "Desayuno", date: "2026-11-01", meal: "desayuno" });
    expect(renameSavedMeal(db, saved.id, "  Desayuno de semana ").name).toBe("Desayuno de semana");
    expect(listSavedMeals(db).map((m) => m.name)).toEqual(["Desayuno de semana"]);
  });

  it("rechaza un nombre vacío o una comida que no existe", () => {
    const db = testDb();
    const avena = makeFood(db, { name: "Avena" });
    addEntry(db, { date: "2026-11-01", meal: "desayuno", foodId: avena.id, grams: 40 });
    const saved = saveMealFromDay(db, { name: "Desayuno", date: "2026-11-01", meal: "desayuno" });
    expect(() => renameSavedMeal(db, saved.id, "   ")).toThrow("La comida guardada necesita un nombre");
    expect(() => renameSavedMeal(db, 999, "Otra")).toThrow("Comida guardada 999 inexistente");
  });
});
