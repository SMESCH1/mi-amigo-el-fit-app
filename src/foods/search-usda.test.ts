import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { searchFoodMatches, type SearchOptions } from "@/foods/search";
import { importUsda } from "@/foods/usda/import";
import { testDb } from "@/test/db";

/**
 * Los casos de la revisión del plan 10 (H21 a H24) con la USDA de verdad: todo `data-src/usda/usda-curado.json`
 * importado en una base en memoria, como lo probó la revisión. Solo busca: la base se arma una vez.
 */
let db: Db;
beforeAll(() => {
  db = testDb();
  importUsda(db);
});

const search = (query: string, options?: SearchOptions) => searchFoodMatches(db, query, 20, options);
const names = (query: string) => search(query).foods.map((f) => f.name);
/** true en las posiciones que cumplen `test`. */
const marks = (list: string[], test: RegExp) => list.map((name) => test.test(name));
/** Todos los true antes que todos los false. */
const firstOnly = (flags: boolean[]) => [...flags].sort((a, b) => Number(b) - Number(a));

describe("con la USDA: correcciones de tipeo (H21)", () => {
  it("'mate' no está: lo que trae sale de corregir y lo dice, y ya no trae los patés", () => {
    const result = search("mate");
    expect(result.foods.length).toBeGreaterThan(0);
    expect(result).toMatchObject({ partial: false, corrected: true });
    expect(result.foods.filter((f) => /pat[eé]/i.test(f.name))).toEqual([]);
  });

  it("'bannana' sigue corrigiendo a la banana", () => {
    const result = search("bannana");
    expect(result).toMatchObject({ partial: false, corrected: true });
    expect(result.foods[0]?.name).toBe("Banana");
  });

  it("con 5 letras no cambia la primera: 'faina' no trae las habas con vaina", () => {
    expect(names("faina").filter((name) => /vaina/i.test(name))).toEqual([]);
  });

  it("lo que está tal cual no sale corregido", () => {
    expect(search("banana")).toMatchObject({ corrected: false });
  });
});

describe("con la USDA: primero lo escrito, después los sinónimos (H22)", () => {
  it("'choclo' trae primero los choclos y después lo que dice maíz", () => {
    const flags = marks(names("choclo"), /choclo/i);
    expect(flags[0]).toBe(true);
    expect(flags).toEqual(firstOnly(flags));
  });

  it("'fideos' trae primero los fideos, no la pasta de wasabi", () => {
    const flags = marks(names("fideos"), /fideo/i);
    expect(flags[0]).toBe(true);
    expect(flags).toEqual(firstOnly(flags));
  });

  it("'pollo hervido' trae la pechuga hervida entre los 5 primeros (los candidatos de Claude)", () => {
    expect(names("pollo hervido").slice(0, 5)).toContain("Pechuga de pollo, sin piel, hervida");
  });
});

describe("con la USDA: los datos (H23)", () => {
  it("'pan blanco' encuentra el pan lactal y el white wheat con su nombre; ninguno se llama Pan blanco", () => {
    const list = names("pan blanco");
    expect(list).toContain("Pan lactal blanco");
    expect(list).toContain("Pan de trigo blanco integral (white wheat)");
    expect(list).not.toContain("Pan blanco");
  });
});

describe("con la USDA: lo parcial y los sinónimos que chocaban (H24)", () => {
  it("'licuado de banana' no trae la manteca batida", () => {
    const result = search("licuado de banana");
    expect(result.partial).toBe(true);
    expect(result.foods.filter((f) => /batid/i.test(f.name))).toEqual([]);
  });

  it("para Claude, dos palabras no traen lo que tiene una sola", () => {
    expect(search("licuado de banana", { minPartialWords: 2 })).toEqual({ foods: [], partial: false, corrected: false });
    expect(search("café con leche", { minPartialWords: 2 })).toEqual({ foods: [], partial: false, corrected: false });
  });
});
