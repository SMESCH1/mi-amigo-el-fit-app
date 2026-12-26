import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  addAlias, addServing, createFood, deleteAlias, deleteServing, getFood, listAliases, listServings,
  markFoodUsed, updateFood, upsertBySourceRef, verifyFood, type FoodPatch, type NewFood,
} from "@/foods/repo";
import type { FoodSource } from "@/db/schema";
import { searchFoods } from "@/foods/search";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

const base = { kcal: 100, proteinG: 2, carbsG: 20, fatG: 1 };

describe("createFood", () => {
  it("guarda el nombre sin espacios y los del LLM nacen sin verificar", () => {
    const db = testDb();
    const arroz = createFood(db, { ...base, name: "  Arroz  ", source: "custom" });
    const empanada = createFood(db, { ...base, name: "Empanada de carne", source: "llm" });
    expect(arroz.name).toBe("Arroz");
    expect(arroz.verified).toBe(true);
    expect(empanada.verified).toBe(false);
    expect(getFood(db, empanada.id)?.name).toBe("Empanada de carne");
  });

  it("rechaza nutrientes negativos y nombres vacíos", () => {
    const db = testDb();
    expect(() => createFood(db, { ...base, kcal: -1, name: "X", source: "custom" })).toThrow("Valor inválido en kcal");
    expect(() => createFood(db, { ...base, name: "   ", source: "custom" })).toThrow("El alimento necesita un nombre");
  });
});

describe("topes, origen y allowlist", () => {
  it("rechaza valores fuera de rango", () => {
    const db = testDb();
    const mk = (o: Partial<NewFood>) => () => createFood(db, { ...base, name: "X", source: "custom", ...o });
    expect(mk({ kcal: 901 })).toThrow("Valor fuera de rango en kcal: 901");
    expect(mk({ proteinG: 101 })).toThrow("Valor fuera de rango en proteinG: 101");
    expect(mk({ carbsG: 101 })).toThrow("Valor fuera de rango en carbsG: 101");
    expect(mk({ fatG: 101 })).toThrow("Valor fuera de rango en fatG: 101");
    expect(mk({ proteinG: 50, carbsG: 40, fatG: 12 })).toThrow("Valor fuera de rango en macros: 102");
    expect(mk({ proteinG: 50, carbsG: 40, fatG: 11 })).not.toThrow();
  });

  it("rechaza un origen inválido al crear y al hacer upsert", () => {
    const db = testDb();
    const bad = "otro" as FoodSource;
    expect(() => createFood(db, { ...base, name: "X", source: bad })).toThrow("Origen de alimento inválido: otro");
    expect(() => upsertBySourceRef(db, { ...base, name: "X", source: bad, sourceRef: "a" })).toThrow(
      "Origen de alimento inválido: otro",
    );
  });

  it("createFood ignora campos que no son editables", () => {
    const db = testDb();
    const food = createFood(db, { ...base, name: "X", source: "custom", id: 500, useCount: 42 } as NewFood);
    expect(food.id).not.toBe(500);
    expect(food.useCount).toBe(0);
  });

  it("updateFood solo cambia los campos del patch permitido", () => {
    const db = testDb();
    const food = createFood(db, { ...base, name: "Y", source: "llm", sourceRef: "r1" });
    const updated = updateFood(db, food.id, {
      name: "X", verified: true, source: "custom", useCount: 999, sourceRef: "zz",
    } as FoodPatch);
    expect(updated).toMatchObject({ name: "X", verified: false, source: "llm", useCount: 0, sourceRef: "r1" });
  });

  it("addAlias y addServing validan que el alimento exista", () => {
    const db = testDb();
    expect(() => addAlias(db, 999, "x")).toThrow("Alimento 999 inexistente");
    expect(() => addServing(db, 999, "taza", 100)).toThrow("Alimento 999 inexistente");
  });
});

describe("upsertBySourceRef", () => {
  it("crea la primera vez y actualiza después, sin duplicar", () => {
    const db = testDb();
    const first = upsertBySourceRef(db, { ...base, name: "Leche", source: "argenfoods", sourceRef: "Leche-1" });
    const second = upsertBySourceRef(db, { ...base, kcal: 62, name: "Leche entera", source: "argenfoods", sourceRef: "Leche-1" });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.food.id).toBe(first.food.id);
    expect(second.food).toMatchObject({ name: "Leche entera", kcal: 62 });
    expect(db.get<{ n: number }>(sql`SELECT count(*) AS n FROM foods`)?.n).toBe(1);
  });
});

describe("edición, verificación y uso", () => {
  it("updateFood valida y actualiza", () => {
    const db = testDb();
    const f = createFood(db, { ...base, name: "Yogur", source: "custom" });
    expect(updateFood(db, f.id, { kcal: 80, name: " Yogur natural " })).toMatchObject({ kcal: 80, name: "Yogur natural" });
    expect(() => updateFood(db, f.id, { fatG: -2 })).toThrow("Valor inválido en fatG");
    expect(() => updateFood(db, 999, { kcal: 1 })).toThrow("Alimento 999 inexistente");
  });

  it("verifyFood marca verificado y markFoodUsed cuenta usos", () => {
    const db = testDb();
    const f = createFood(db, { ...base, name: "Milanesa", source: "llm" });
    expect(verifyFood(db, f.id).verified).toBe(true);
    markFoodUsed(db, f.id, "2026-11-10T12:00:00.000Z");
    markFoodUsed(db, f.id, "2026-11-10T13:00:00.000Z");
    expect(getFood(db, f.id)).toMatchObject({ useCount: 2, lastUsedAt: "2026-11-10T13:00:00.000Z" });
  });
});

describe("alias y porciones", () => {
  it("guarda alias en minúscula y sin duplicar", () => {
    const db = testDb();
    const f = createFood(db, { ...base, name: "Palta", source: "custom" });
    addAlias(db, f.id, " Aguacate ");
    addAlias(db, f.id, "aguacate");
    expect(listAliases(db, f.id)).toEqual(["aguacate"]);
    expect(() => addAlias(db, f.id, "  ")).toThrow("El alias está vacío");
  });

  it("addAlias devuelve si insertó: false con un nombre repetido, aunque cambien las mayúsculas", () => {
    const db = testDb();
    const f = createFood(db, { ...base, name: "Palta", source: "custom" });
    expect(addAlias(db, f.id, "Aguacate")).toBe(true);
    expect(addAlias(db, f.id, " AGUACATE ")).toBe(false);
    expect(listAliases(db, f.id)).toEqual(["aguacate"]);
  });

  it("guarda porciones con gramos positivos", () => {
    const db = testDb();
    const f = createFood(db, { ...base, name: "Empanada", source: "custom" });
    addServing(db, f.id, "1 unidad", 120);
    expect(listServings(db, f.id)).toMatchObject([{ label: "1 unidad", grams: 120 }]);
    expect(() => addServing(db, f.id, "nada", 0)).toThrow("Los gramos de la porción tienen que ser mayores que cero");
  });
});

describe("validación de campos opcionales y patches", () => {
  it("valida fibra, sodio y porción por defecto", () => {
    const db = testDb();
    expect(() => createFood(db, { ...base, name: "X", source: "custom", fiberG: -5 })).toThrow("Valor inválido en fiberG");
    expect(() => createFood(db, { ...base, name: "X", source: "custom", sodiumMg: Number.NaN })).toThrow("Valor inválido en sodiumMg");
    expect(() => createFood(db, { ...base, name: "X", source: "custom", defaultServingG: 0 })).toThrow("Valor inválido en defaultServingG");
  });

  it("updateFood ignora claves undefined y devuelve el alimento con un patch vacío", () => {
    const db = testDb();
    const f = createFood(db, { ...base, name: "Yogur", source: "custom" });
    expect(updateFood(db, f.id, {})).toMatchObject({ name: "Yogur", kcal: 100 });
    expect(updateFood(db, f.id, { kcal: undefined, name: undefined, fatG: 2 })).toMatchObject({ name: "Yogur", kcal: 100, fatG: 2 });
  });

  it("una reimportación conserva uso, verificación y alias", () => {
    const db = testDb();
    const { food } = upsertBySourceRef(db, { ...base, name: "Leche", source: "argenfoods", sourceRef: "Leche-1" });
    markFoodUsed(db, food.id, "2026-11-10T12:00:00.000Z");
    addAlias(db, food.id, "leche entera");
    upsertBySourceRef(db, { ...base, kcal: 62, name: "Leche", source: "argenfoods", sourceRef: "Leche-1" });
    expect(getFood(db, food.id)).toMatchObject({ kcal: 62, useCount: 1, verified: true });
    expect(listAliases(db, food.id)).toEqual(["leche entera"]);
  });
});

describe("borrar porciones y otros nombres", () => {
  it("deleteServing borra solo la porción de ese alimento", () => {
    const db = testDb();
    const a = makeFood(db);
    const b = makeFood(db, { name: "Otro" });
    const taza = addServing(db, a.id, "Taza", 80);
    addServing(db, b.id, "Taza", 90);
    expect(deleteServing(db, b.id, taza.id)).toBe(false);
    expect(deleteServing(db, a.id, taza.id)).toBe(true);
    expect(listServings(db, a.id)).toEqual([]);
    expect(listServings(db, b.id)).toHaveLength(1);
  });

  it("deleteAlias normaliza como addAlias y la búsqueda deja de encontrarlo", () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur casero" });
    addAlias(db, yogur.id, "Bebible");
    expect(deleteAlias(db, yogur.id, "  BEBIBLE ")).toBe(true);
    expect(listAliases(db, yogur.id)).toEqual([]);
    expect(searchFoods(db, "bebible")).toEqual([]);
    expect(deleteAlias(db, yogur.id, "bebible")).toBe(false);
  });
});
