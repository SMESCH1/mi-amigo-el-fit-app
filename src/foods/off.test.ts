import { describe, expect, it, vi } from "vitest";
import { fetchOffProduct, mapOffProduct } from "@/foods/off";

// Producto sintético: los valores son inventados (los datos reales de OFF son ODbL).
const RAW = {
  product_name: "Galletitas de prueba",
  brands: "Marca Prueba, Otra Marca",
  nutriments: {
    "energy-kcal_100g": 420,
    proteins_100g: 9.5,
    carbohydrates_100g: 70,
    fat_100g: 11,
    fiber_100g: 3,
    sodium_100g: 0.6,
  },
};
const CODE = "7791234567898";

describe("mapOffProduct", () => {
  it("arma el alimento completo, con la primera marca y el sodio en mg", () => {
    expect(mapOffProduct(RAW, CODE)).toEqual({
      food: {
        name: "Galletitas de prueba",
        brand: "Marca Prueba",
        source: "off",
        sourceRef: CODE,
        kcal: 420,
        proteinG: 9.5,
        carbsG: 70,
        fatG: 11,
        fiberG: 3,
        sodiumMg: 600,
      },
      prefill: { name: "Galletitas de prueba", brand: "Marca Prueba", kcal: 420, proteinG: 9.5, carbsG: 70, fatG: 11 },
    });
  });

  it("prefiere el nombre en castellano y calcula las kcal desde los kJ", () => {
    const raw = { ...RAW, product_name: "Crackers", product_name_es: "Galletitas", nutriments: { ...RAW.nutriments, "energy-kcal_100g": undefined, energy_100g: 1757 } };
    const { food } = mapOffProduct(raw, CODE);
    expect(food?.name).toBe("Galletitas");
    expect(food?.kcal).toBe(419.9);
  });

  it("acepta números que vienen como texto", () => {
    const raw = { ...RAW, nutriments: { ...RAW.nutriments, proteins_100g: "9.5" } };
    expect(mapOffProduct(raw, CODE).food?.proteinG).toBe(9.5);
  });

  it("si falta un macro, no hay alimento pero sí prefill", () => {
    const raw = { ...RAW, nutriments: { ...RAW.nutriments, fat_100g: undefined } };
    expect(mapOffProduct(raw, CODE)).toEqual({
      food: null,
      prefill: { name: "Galletitas de prueba", brand: "Marca Prueba", kcal: 420, proteinG: 9.5, carbsG: 70, fatG: null },
    });
  });

  it("si un valor se pasa de los topes, no hay alimento: lo corrige el usuario con la etiqueta", () => {
    const raw = { ...RAW, nutriments: { ...RAW.nutriments, proteins_100g: 120 } };
    expect(mapOffProduct(raw, CODE).food).toBeNull();
    expect(mapOffProduct(raw, CODE).prefill.proteinG).toBe(120);
  });

  it("sin nombre no hay alimento", () => {
    expect(mapOffProduct({ ...RAW, product_name: "  " }, CODE).food).toBeNull();
  });

  it("tolera cualquier cosa rara sin tirar error", () => {
    const empty = { name: null, brand: null, kcal: null, proteinG: null, carbsG: null, fatG: null };
    expect(mapOffProduct(null, CODE)).toEqual({ food: null, prefill: empty });
    expect(mapOffProduct("x", CODE)).toEqual({ food: null, prefill: empty });
    expect(mapOffProduct({ nutriments: "x" }, CODE)).toEqual({ food: null, prefill: empty });
  });

  it.each([false, " ", [], "0x5", true, ["7"]])("un valor raro (%j) es un faltante, no un número", (weird) => {
    const raw = { ...RAW, nutriments: { ...RAW.nutriments, fat_100g: weird } };
    const result = mapOffProduct(raw, CODE);
    expect(result.food).toBeNull();
    expect(result.prefill.fatG).toBeNull();
  });

  it("un valor enorme no deja kcal en Infinity", () => {
    const raw = { ...RAW, nutriments: { ...RAW.nutriments, "energy-kcal_100g": undefined, energy_100g: 1e308 } };
    expect(mapOffProduct(raw, CODE).prefill.kcal).toBeNull();
  });

  it("un sodio absurdo se descarta y el alimento se crea igual", () => {
    const raw = { ...RAW, nutriments: { ...RAW.nutriments, sodium_100g: 1e306 } };
    const { food } = mapOffProduct(raw, CODE);
    expect(food).not.toBeNull();
    expect(food?.sodiumMg).toBeNull();
  });

  it("un nombre en castellano en blanco cae al nombre general", () => {
    expect(mapOffProduct({ ...RAW, product_name_es: "   " }, CODE).food?.name).toBe("Galletitas de prueba");
  });

  it("reemplaza los caracteres de control por espacios", () => {
    expect(mapOffProduct({ ...RAW, product_name: "Galle\u0000ti\ntas\u0007" }, CODE).prefill.name).toBe("Galle ti tas");
  });

  it("no parte un emoji al recortar", () => {
    const name = mapOffProduct({ ...RAW, product_name: `${"a".repeat(79)}😀 más texto` }, CODE).prefill.name ?? "";
    expect(name).not.toMatch(/[\ud800-\udbff]$/);
    expect(Array.from(name)).toHaveLength(80);
  });

  it("recorta nombres y marcas largos", () => {
    const { food } = mapOffProduct({ ...RAW, product_name: "a".repeat(200), brands: "b".repeat(200) }, CODE);
    expect(food?.name).toHaveLength(80);
    expect(food?.brand).toHaveLength(60);
  });
});

describe("fetchOffProduct", () => {
  function fakeFetch(status: number, body: unknown) {
    return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  }

  it("pide solo los campos que usa, con un User-Agent sin datos personales", async () => {
    const fetchImpl = fakeFetch(200, { status: 1, product: RAW });
    expect(await fetchOffProduct(CODE, fetchImpl)).toEqual({ found: true, raw: RAW });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://world.openfoodfacts.org/api/v2/product/7791234567898.json?fields=code,product_name,product_name_es,brands,nutriments",
    );
    expect(new Headers(init.headers).get("user-agent")).toBe("mi-amigo-el-fit/0.1 (uso personal)");
  });

  it("404, o status 0, es no encontrado", async () => {
    expect(await fetchOffProduct(CODE, fakeFetch(404, { status: 0 }))).toEqual({ found: false });
    expect(await fetchOffProduct(CODE, fakeFetch(200, { status: 0 }))).toEqual({ found: false });
  });

  it("un error del servidor tira error: no es lo mismo que no encontrado", async () => {
    await expect(fetchOffProduct(CODE, fakeFetch(503, {}))).rejects.toThrow("Open Food Facts respondió 503");
  });
});
