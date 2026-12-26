import { describe, expect, it } from "vitest";
import { ACTIVITY_LEVELS, FOOD_SOURCES, MEALS, OBJECTIVES, SEXES } from "@/db/schema";
import { ACTIVITY_LABELS, MEAL_LABELS, OBJECTIVE_LABELS, SEX_LABELS, SOURCE_DETAILS, SOURCE_LABELS } from "@/ui/labels";
import { pickMeal } from "@/ui/params";

const sortedKeys = (o: object) => Object.keys(o).sort();
const sorted = (a: readonly string[]) => [...a].sort();

describe("etiquetas sincronizadas con el esquema", () => {
  it("cubren exactamente los valores del esquema", () => {
    expect(sortedKeys(MEAL_LABELS)).toEqual(sorted(MEALS));
    expect(sortedKeys(SEX_LABELS)).toEqual(sorted(SEXES));
    expect(sortedKeys(ACTIVITY_LABELS)).toEqual(sorted(ACTIVITY_LEVELS));
    expect(sortedKeys(OBJECTIVE_LABELS)).toEqual(sorted(OBJECTIVES));
    expect(sortedKeys(SOURCE_LABELS)).toEqual(sorted(FOOD_SOURCES));
    expect(sortedKeys(SOURCE_DETAILS)).toEqual(sorted(FOOD_SOURCES));
  });
});

describe("pickMeal", () => {
  it("acepta todas las comidas del esquema", () => {
    for (const meal of MEALS) {
      const fallback = MEALS.find((m) => m !== meal)!;
      expect(pickMeal(meal, fallback)).toBe(meal);
    }
  });
});
