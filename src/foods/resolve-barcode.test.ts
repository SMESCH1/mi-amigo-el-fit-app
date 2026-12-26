import { describe, expect, it, vi } from "vitest";
import { hasValidCheckDigit } from "@/foods/barcode";
import { createFood, getFood } from "@/foods/repo";
import { getCachedOff, putCachedOff } from "@/foods/off-cache";
import { resolveBarcode } from "@/foods/resolve-barcode";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

const CODE = "7791234567898";
const RAW = {
  product_name: "Galletitas de prueba",
  brands: "Marca Prueba",
  nutriments: { "energy-kcal_100g": 420, proteins_100g: 9.5, carbohydrates_100g: 70, fat_100g: 11 },
};
const neverFetch = () => vi.fn(async () => {
  throw new Error("no tenía que consultar OFF");
});

describe("resolveBarcode", () => {
  it("primero, un alimento propio con ese código", async () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur casero", sourceRef: CODE });
    putCachedOff(db, CODE, { found: true, raw: RAW });
    expect(await resolveBarcode(db, CODE, { fetchProduct: neverFetch() })).toEqual({ kind: "food", foodId: yogur.id });
  });

  it("después, un alimento de OFF ya creado", async () => {
    const db = testDb();
    const galletitas = createFood(db, { name: "Galletitas", source: "off", sourceRef: CODE, kcal: 420, proteinG: 9.5, carbsG: 70, fatG: 11 });
    expect(await resolveBarcode(db, CODE, { fetchProduct: neverFetch() })).toEqual({ kind: "food", foodId: galletitas.id });
  });

  it("con la cache completa crea el alimento de OFF una sola vez", async () => {
    const db = testDb();
    putCachedOff(db, CODE, { found: true, raw: RAW });
    const first = await resolveBarcode(db, CODE, { fetchProduct: neverFetch() });
    expect(first.kind).toBe("food");
    const foodId = first.kind === "food" ? first.foodId : 0;
    expect(getFood(db, foodId)).toMatchObject({ name: "Galletitas de prueba", source: "off", sourceRef: CODE, kcal: 420 });
    expect(await resolveBarcode(db, CODE, { fetchProduct: neverFetch() })).toEqual({ kind: "food", foodId });
  });

  it("con la cache incompleta va al alta con lo que haya", async () => {
    const db = testDb();
    putCachedOff(db, CODE, { found: true, raw: { ...RAW, nutriments: { "energy-kcal_100g": 420 } } });
    expect(await resolveBarcode(db, CODE, { fetchProduct: neverFetch() })).toEqual({
      kind: "new",
      barcode: CODE,
      prefill: { name: "Galletitas de prueba", brand: "Marca Prueba", kcal: 420, proteinG: null, carbsG: null, fatG: null },
      offline: false,
    });
  });

  it("con un no encontrado en la cache va al alta sin consultar", async () => {
    const db = testDb();
    putCachedOff(db, CODE, { found: false });
    expect(await resolveBarcode(db, CODE, { fetchProduct: neverFetch() })).toEqual({ kind: "new", barcode: CODE, prefill: null, offline: false });
  });

  it("si no está en ningún lado, consulta OFF una vez y guarda la respuesta", async () => {
    const db = testDb();
    const fetchProduct = vi.fn(async () => ({ found: true as const, raw: RAW }));
    const result = await resolveBarcode(db, CODE, { fetchProduct });
    expect(result.kind).toBe("food");
    expect(fetchProduct).toHaveBeenCalledOnce();
    expect(fetchProduct).toHaveBeenCalledWith(CODE);
    expect(getCachedOff(db, CODE)).toEqual({ found: true, raw: RAW });
  });

  it("un código de balanza (EAN-13 que empieza con 2) va al alta sin consultar ni guardar", async () => {
    const db = testDb();
    const code = "2001234000000";
    expect(hasValidCheckDigit(code)).toBe(true);
    const fetchProduct = vi.fn(async () => ({ found: false as const }));
    expect(await resolveBarcode(db, code, { fetchProduct })).toEqual({ kind: "new", barcode: code, prefill: null, offline: false });
    expect(fetchProduct).not.toHaveBeenCalled();
    expect(getCachedOff(db, code)).toBeUndefined();
  });

  it("un alimento propio con código de balanza se encuentra primero", async () => {
    const db = testDb();
    const code = "2001234000000";
    const fiambre = makeFood(db, { name: "Jamón", sourceRef: code });
    expect(await resolveBarcode(db, code, { fetchProduct: neverFetch() })).toEqual({ kind: "food", foodId: fiambre.id });
  });

  it("si OFF no responde, va al alta avisando y no guarda nada", async () => {
    const db = testDb();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const fetchProduct = vi.fn(async () => {
        throw new Error("timeout");
      });
      expect(await resolveBarcode(db, CODE, { fetchProduct })).toEqual({ kind: "new", barcode: CODE, prefill: null, offline: true });
      expect(getCachedOff(db, CODE)).toBeUndefined();
    } finally {
      error.mockRestore();
    }
  });
});
