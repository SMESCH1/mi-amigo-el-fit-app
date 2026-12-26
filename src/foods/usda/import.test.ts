import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { addAlias, findBySourceRef, listAliases, markFoodUsed, updateFood } from "@/foods/repo";
import { searchFoods } from "@/foods/search";
import { formatCuratedFile } from "@/foods/usda/build";
import { USDA_ATTRIBUTION, USDA_SOURCE, type UsdaCuratedFile, type UsdaFood } from "@/foods/usda/data";
import { importUsda, importUsdaFoods } from "@/foods/usda/import";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

// Valores de ejemplo, redondos: no son los de la USDA.
const PALTA: UsdaFood = {
  fdcId: 171705, nombre: "Palta, cruda", en: "Avocados, raw, all commercial varieties",
  kcal: 160, proteinG: 2, carbsG: 1.8, fatG: 14.7, fiberG: 6.7, sodiumMg: 7,
};
const AVENA: UsdaFood = {
  fdcId: 173904, nombre: "Avena arrollada, cruda", en: "Cereals, oats, regular and quick, not fortified, dry",
  kcal: 379, proteinG: 13.2, carbsG: 57.6, fatG: 6.5, fiberG: 10.1, sodiumMg: 6,
};

const count = (db: ReturnType<typeof testDb>) => db.get<{ n: number }>(sql`SELECT count(*) AS n FROM foods`)?.n;

let dir: string | null = null;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = null;
});

function curatedFile(alimentos: UsdaFood[]): string {
  dir = mkdtempSync(path.join(os.tmpdir(), "usda-"));
  const file: UsdaCuratedFile = {
    fuente: USDA_SOURCE.name, version: USDA_SOURCE.release, archivo: USDA_SOURCE.file, licencia: USDA_SOURCE.license,
    atribucion: USDA_ATTRIBUTION, alimentos,
  };
  const target = path.join(dir, "usda-curado.json");
  writeFileSync(target, formatCuratedFile(file));
  return target;
}

describe("importUsdaFoods", () => {
  it("carga como usda, verificados, con el fdcId como referencia, y se encuentran por el nombre en castellano", () => {
    const db = testDb();
    expect(importUsdaFoods(db, [PALTA, AVENA])).toEqual({ created: 2, updated: 0, total: 2 });
    expect(findBySourceRef(db, "usda", "171705")).toMatchObject({
      name: "Palta, cruda", source: "usda", verified: true, kcal: 160, carbsG: 1.8, fiberG: 6.7, sodiumMg: 7, kcalComputed: false,
    });
    expect(searchFoods(db, "aguacate").map((f) => f.name)).toEqual(["Palta, cruda"]);
  });

  it("es idempotente y conserva lo del usuario; un nombre corregido se actualiza", () => {
    const db = testDb();
    importUsdaFoods(db, [PALTA]);
    const palta = findBySourceRef(db, "usda", "171705");
    if (!palta) throw new Error("no se importó");
    updateFood(db, palta.id, { defaultServingG: 30 });
    addAlias(db, palta.id, "aguacate hass");
    markFoodUsed(db, palta.id, "2026-11-10T09:00:00.000Z");
    expect(importUsdaFoods(db, [{ ...PALTA, nombre: "Palta Hass, cruda" }])).toEqual({ created: 0, updated: 1, total: 1 });
    expect(count(db)).toBe(1);
    expect(findBySourceRef(db, "usda", "171705")).toMatchObject({ name: "Palta Hass, cruda", defaultServingG: 30, useCount: 1 });
    expect(listAliases(db, palta.id)).toEqual(["aguacate hass"]);
  });

  it("no toca ARGENFOODS ni lo propio, aunque tengan la misma referencia o el mismo nombre", () => {
    const db = testDb();
    const argenfoods = makeFood(db, { name: "Palta, cruda", source: "argenfoods", sourceRef: "171705", kcal: 150 });
    const propia = makeFood(db, { name: "Palta, cruda", kcal: 140 });
    importUsdaFoods(db, [PALTA]);
    expect(count(db)).toBe(3);
    expect(findBySourceRef(db, "argenfoods", "171705")).toMatchObject({ id: argenfoods.id, kcal: 150 });
    expect(searchFoods(db, "palta").map((f) => f.id)).toContain(propia.id);
  });

  it("todo o nada: un valor fuera de rango no deja ninguno a medias", () => {
    const db = testDb();
    expect(() => importUsdaFoods(db, [PALTA, { ...AVENA, kcal: 950 }])).toThrow("Valor fuera de rango en kcal");
    expect(count(db)).toBe(0);
  });
});

describe("importUsda", () => {
  it("lee y valida el archivo curado", () => {
    const db = testDb();
    expect(importUsda(db, curatedFile([PALTA, AVENA]))).toEqual({ created: 2, updated: 0, total: 2 });
  });

  it("un archivo inválido falla antes de escribir", () => {
    const db = testDb();
    expect(() => importUsda(db, curatedFile([PALTA, { ...AVENA, nombre: "Palta, cruda" }]))).toThrow(/Nombre repetido/);
    expect(() => importUsda(db, curatedFile([{ ...PALTA, proteinG: -1 }]))).toThrow();
    expect(count(db)).toBe(0);
  });
});
