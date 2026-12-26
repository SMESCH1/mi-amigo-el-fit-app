import { describe, expect, it } from "vitest";
import { offCache } from "@/db/schema";
import { getCachedOff, putCachedOff } from "@/foods/off-cache";
import { testDb } from "@/test/db";

const COMPLETE = {
  product_name: "Galletitas",
  nutriments: { "energy-kcal_100g": 420, proteins_100g: 9.5, carbohydrates_100g: 70, fat_100g: 11 },
};

const CODE = "7791234567898";
const NOW = new Date("2026-11-12T15:00:00Z");
const daysLater = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

describe("off_cache", () => {
  it("sin fila, undefined", () => {
    expect(getCachedOff(testDb(), CODE, NOW)).toBeUndefined();
  });

  it("un producto completo queda para siempre", () => {
    const db = testDb();
    putCachedOff(db, CODE, { found: true, raw: COMPLETE }, NOW);
    expect(getCachedOff(db, CODE, daysLater(400))).toEqual({ found: true, raw: COMPLETE });
  });

  it("un producto incompleto vale 30 días", () => {
    const db = testDb();
    putCachedOff(db, CODE, { found: true, raw: { product_name: "Galletitas" } }, NOW);
    expect(getCachedOff(db, CODE, daysLater(29))).toEqual({ found: true, raw: { product_name: "Galletitas" } });
    expect(getCachedOff(db, CODE, daysLater(31))).toBeUndefined();
  });

  it("un raw_json corrupto equivale a no tener cache", () => {
    const db = testDb();
    db.insert(offCache).values({ barcode: CODE, rawJson: "{roto", found: true, fetchedAt: NOW.toISOString() }).run();
    expect(getCachedOff(db, CODE, NOW)).toBeUndefined();
  });

  it("un no encontrado vale 30 días", () => {
    const db = testDb();
    putCachedOff(db, CODE, { found: false }, NOW);
    expect(getCachedOff(db, CODE, daysLater(29))).toEqual({ found: false });
    expect(getCachedOff(db, CODE, daysLater(31))).toBeUndefined();
  });

  it("guardar de nuevo reemplaza", () => {
    const db = testDb();
    putCachedOff(db, CODE, { found: false }, NOW);
    putCachedOff(db, CODE, { found: true, raw: { product_name: "Ahora sí" } }, daysLater(40));
    expect(getCachedOff(db, CODE, daysLater(41))).toEqual({ found: true, raw: { product_name: "Ahora sí" } });
  });
});
