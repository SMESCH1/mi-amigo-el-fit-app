import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addEntry } from "@/diary/entries";
import { saveMealFromDay } from "@/diary/saved-meals";
import { countOwnFoods, deleteOwnFood, describeUsage, foodUsage, isOwnFood, listOwnFoods, requireOwnFood } from "@/foods/own";
import { addAlias, addServing, createFood, getFood, listAliases, listServings } from "@/foods/repo";
import { searchFoods } from "@/foods/search";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

const ARROZ_UNLU = { name: "Arroz blanco", source: "argenfoods", sourceRef: "A1", kcal: 130, proteinG: 2.5, carbsG: 28, fatG: 0.5 } as const;

describe("alimentos propios", () => {
  it("lista los propios y los estimados por Claude, por nombre", () => {
    const db = testDb();
    makeFood(db, { name: "Yogur casero" });
    createFood(db, ARROZ_UNLU);
    createFood(db, { name: "Empanada de carne", source: "llm", kcal: 280, proteinG: 10, carbsG: 25, fatG: 15 });
    expect(listOwnFoods(db).map((f) => f.name)).toEqual(["Empanada de carne", "Yogur casero"]);
  });

  it("countOwnFoods cuenta los propios y los estimados por Claude, no los de ARGENFOODS", () => {
    const db = testDb();
    expect(countOwnFoods(db)).toBe(0);
    makeFood(db, { name: "Yogur casero" });
    createFood(db, ARROZ_UNLU);
    createFood(db, { name: "Empanada de carne", source: "llm", kcal: 280, proteinG: 10, carbsG: 25, fatG: 15 });
    expect(countOwnFoods(db)).toBe(2);
  });

  it("isOwnFood: solo custom y llm", () => {
    const db = testDb();
    expect(isOwnFood(makeFood(db))).toBe(true);
    expect(isOwnFood(createFood(db, ARROZ_UNLU))).toBe(false);
  });

  it("requireOwnFood rechaza los de ARGENFOODS y los que no existen", () => {
    const db = testDb();
    const arroz = createFood(db, ARROZ_UNLU);
    expect(() => requireOwnFood(db, arroz.id)).toThrow("Solo se pueden cambiar los alimentos propios");
    expect(() => requireOwnFood(db, 999)).toThrow("Alimento 999 inexistente");
  });

  it("foodUsage cuenta entradas del diario y comidas guardadas", () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur casero" });
    addEntry(db, { date: "2026-11-01", meal: "desayuno", foodId: yogur.id, grams: 200 });
    addEntry(db, { date: "2026-11-02", meal: "desayuno", foodId: yogur.id, grams: 200 });
    saveMealFromDay(db, { name: "Desayuno", date: "2026-11-01", meal: "desayuno" });
    expect(foodUsage(db, yogur.id)).toEqual({ entries: 2, savedMeals: 1 });
  });

  it("describeUsage arma la frase, o null si no se usa", () => {
    expect(describeUsage({ entries: 0, savedMeals: 0 })).toBeNull();
    expect(describeUsage({ entries: 1, savedMeals: 0 })).toBe("1 entrada del diario");
    expect(describeUsage({ entries: 2, savedMeals: 1 })).toBe("2 entradas del diario y 1 comida guardada");
    expect(describeUsage({ entries: 0, savedMeals: 3 })).toBe("3 comidas guardadas");
  });

  it("no borra un alimento en uso y dice dónde está", () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur casero" });
    addEntry(db, { date: "2026-11-01", meal: "desayuno", foodId: yogur.id, grams: 200 });
    expect(() => deleteOwnFood(db, yogur.id)).toThrow("No se puede borrar: está en 1 entrada del diario.");
    expect(getFood(db, yogur.id)).toBeDefined();
  });

  it("borra un alimento sin uso, con sus porciones y otros nombres, y la búsqueda deja de encontrarlo", () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur casero" });
    addServing(db, yogur.id, "Pote", 190);
    addAlias(db, yogur.id, "bebible");
    expect(searchFoods(db, "bebible").map((f) => f.id)).toEqual([yogur.id]);
    deleteOwnFood(db, yogur.id);
    expect(getFood(db, yogur.id)).toBeUndefined();
    expect(listServings(db, yogur.id)).toEqual([]);
    expect(listAliases(db, yogur.id)).toEqual([]);
    expect(searchFoods(db, "bebible")).toEqual([]);
    expect(searchFoods(db, "casero")).toEqual([]);
    // searchFoods hace join con foods: una fila vieja del índice no se vería ahí. Se mira el índice directo.
    expect(db.all(sql`SELECT food_id FROM foods_fts WHERE food_id = ${yogur.id}`)).toEqual([]);
  });

  it("ordena en castellano: sin distinguir mayúsculas ni tildes, con la ñ después de la n", () => {
    const db = testDb();
    for (const name of ["yogur casero", "Zapallo asado", "Ñoquis caseros", "Arroz con leche", "Ómelette", "Nachos"]) {
      makeFood(db, { name });
    }
    expect(listOwnFoods(db).map((f) => f.name)).toEqual([
      "Arroz con leche",
      "Nachos",
      "Ñoquis caseros",
      "Ómelette",
      "yogur casero",
      "Zapallo asado",
    ]);
  });

  it("no borra uno de ARGENFOODS", () => {
    const db = testDb();
    const arroz = createFood(db, ARROZ_UNLU);
    expect(() => deleteOwnFood(db, arroz.id)).toThrow("Solo se pueden cambiar los alimentos propios");
  });
});
