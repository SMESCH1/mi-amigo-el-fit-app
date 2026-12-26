import { describe, expect, it } from "vitest";
import { assertValid } from "@/foods/repo";
import { USDA_ATTRIBUTION, USDA_SOURCE } from "@/foods/usda/data";
import { readCuratedUsda } from "@/foods/usda/import";

/** Lo que se commitea (plan 10, ADR-0011): el esquema lo valida `readCuratedUsda`; acá, lo que se acordó. */
const file = readCuratedUsda();

/** Primeras palabras del SR Legacy: si un nombre empieza así, quedó en inglés. */
const ENGLISH_START = /^(Beef|Pork|Chicken|Turkey|Lamb|Fish|Cheese|Milk|Beans|Beverages|Cereals|Cookies|Crackers|Nuts|Seeds|Sauce|Soup|Bread|Oil)\b/;

describe("data-src/usda/usda-curado.json", () => {
  it("es el SR Legacy 2018-04, con la licencia y la cita de FoodData Central", () => {
    expect(file).toMatchObject({ archivo: USDA_SOURCE.file, version: USDA_SOURCE.release, licencia: USDA_SOURCE.license, atribucion: USDA_ATTRIBUTION });
  });

  it("tiene entre 1.500 y 3.000 alimentos, ordenados por fdcId", () => {
    expect(file.alimentos.length).toBeGreaterThanOrEqual(1500);
    expect(file.alimentos.length).toBeLessThanOrEqual(3000);
    const ids = file.alimentos.map((f) => f.fdcId);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  });

  it("cada alimento entra en los rangos de la app", () => {
    for (const food of file.alimentos) expect(() => assertValid({ name: food.nombre, ...food }), String(food.fdcId)).not.toThrow();
  });

  it("sin fibra, hasta 5 g de carbohidratos: esos son los totales y no los disponibles (H23, ADR-0011)", () => {
    for (const food of file.alimentos) {
      if (food.fiberG === null) expect(food.carbsG, String(food.fdcId)).toBeLessThanOrEqual(5);
    }
  });

  it("el white wheat (167532) no se llama Pan blanco: es integral (H23)", () => {
    expect(file.alimentos.find((f) => f.fdcId === 167532)?.nombre).toBe("Pan de trigo blanco integral (white wheat)");
    expect(file.alimentos.some((f) => f.nombre === "Pan blanco")).toBe(false);
  });

  it("los nombres están en castellano", () => {
    for (const food of file.alimentos) {
      expect(food.nombre.toLowerCase(), String(food.fdcId)).not.toBe(food.en.toLowerCase());
      expect(food.nombre, String(food.fdcId)).not.toMatch(ENGLISH_START);
    }
  });
});
