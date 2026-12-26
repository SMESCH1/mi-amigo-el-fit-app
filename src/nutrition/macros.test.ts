import { describe, expect, it } from "vitest";
import { atwaterKcal, macrosForGrams, round1, sumMacros } from "@/nutrition/macros";

describe("macrosForGrams", () => {
  it("escala desde 100 g y redondea a un decimal", () => {
    expect(macrosForGrams({ kcal: 82, proteinG: 1.4, carbsG: 19.2, fatG: 0.2 }, 150)).toEqual({
      kcal: 123,
      proteinG: 2.1,
      carbsG: 28.8,
      fatG: 0.3,
    });
  });

  it("da cero con cero gramos", () => {
    expect(macrosForGrams({ kcal: 82, proteinG: 1.4, carbsG: 19.2, fatG: 0.2 }, 0)).toEqual({
      kcal: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
    });
  });
});

describe("sumMacros", () => {
  it("suma sin arrastrar error de punto flotante", () => {
    expect(
      sumMacros([
        { kcal: 0.1, proteinG: 0.2, carbsG: 0, fatG: 0 },
        { kcal: 0.2, proteinG: 0.1, carbsG: 0, fatG: 0 },
      ]),
    ).toEqual({ kcal: 0.3, proteinG: 0.3, carbsG: 0, fatG: 0 });
  });

  it("devuelve ceros con la lista vacía", () => {
    expect(sumMacros([])).toEqual({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
  });
});

describe("atwaterKcal y round1", () => {
  it("usa 4/4/9", () => {
    expect(atwaterKcal({ proteinG: 10, carbsG: 20, fatG: 5 })).toBe(165);
  });

  it("redondea a un decimal", () => {
    expect(round1(2.0999999999999996)).toBe(2.1);
  });
});
