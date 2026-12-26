import { describe, expect, it } from "vitest";
import { bmi, bmiCategory, bodyNumbers, weeklyChangeKg } from "@/nutrition/body";
import { calculateGoals } from "@/nutrition/goals";

/** El hombre de 30 años, 180 cm y 80 kg de goals.test.ts: basal 1780 y gasto 2759 con actividad moderada. */
const INPUT = {
  sex: "hombre" as const,
  birthDate: "1996-11-10",
  heightCm: 180,
  activityLevel: "moderada" as const,
  objective: "bajar_suave" as const,
  weightKg: 80,
  today: "2026-11-13",
};

describe("bmi y bmiCategory", () => {
  it("kg / m², con un decimal", () => {
    expect(bmi(80, 180)).toBe(24.7);
    expect(bmi(82.5, 178)).toBe(26);
    expect(bmi(50, 170)).toBe(17.3);
  });

  it("los cortes de la OMS, sobre el número redondeado", () => {
    expect(bmiCategory(18.4)).toBe("bajo_peso");
    expect(bmiCategory(18.5)).toBe("normal");
    expect(bmiCategory(24.9)).toBe("normal");
    expect(bmiCategory(25)).toBe("sobrepeso");
    expect(bmiCategory(30)).toBe("obesidad_1");
    expect(bmiCategory(35)).toBe("obesidad_2");
    expect(bmiCategory(40)).toBe("obesidad_3");
    // 24,96 se muestra como 25: la categoría es la del número que se ve.
    expect(bmiCategory(bmi(80.9, 180))).toBe("sobrepeso");
  });
});

describe("weeklyChangeKg", () => {
  it("7.700 kcal por kg: 550 kcal por día de déficit son medio kilo por semana", () => {
    expect(weeklyChangeKg(2209, 2759)).toBe(-0.5);
    expect(weeklyChangeKg(3035, 2759)).toBe(0.3);
    expect(weeklyChangeKg(2759, 2759)).toBe(0);
    expect(Object.is(weeklyChangeKg(2758, 2759), -0)).toBe(false);
  });
});

describe("bodyNumbers", () => {
  it("edad, IMC, basal, gasto y la calculadora para cada objetivo, con las funciones de la app", () => {
    const n = bodyNumbers(INPUT);
    expect(n).toMatchObject({
      ageYears: 30, bmi: 24.7, bmiCategory: "normal", bmr: 1780, tdee: 2759, activityFactor: 1.55, objective: "bajar_suave",
    });
    expect(n.byObjective).toEqual({
      bajar: { kcal: 2207, proteinG: 144, carbsG: 271, fatG: 61, waterMl: 2800, weeklyChangeKg: -0.5 },
      bajar_suave: { kcal: 2483, proteinG: 144, carbsG: 322, fatG: 69, waterMl: 2800, weeklyChangeKg: -0.3 },
      mantener: { kcal: 2759, proteinG: 144, carbsG: 373, fatG: 77, waterMl: 2800, weeklyChangeKg: 0 },
      subir: { kcal: 3035, proteinG: 144, carbsG: 426, fatG: 84, waterMl: 2800, weeklyChangeKg: 0.3 },
    });
  });

  it("no duplica fórmulas: cada objetivo coincide con calculateGoals", () => {
    const n = bodyNumbers({ ...INPUT, sex: "mujer", weightKg: 61.3, heightCm: 163, activityLevel: "ligera" });
    const g = calculateGoals({ sex: "mujer", ageYears: 30, heightCm: 163, weightKg: 61.3, activity: "ligera", objective: "mantener" });
    expect(n.byObjective.mantener).toMatchObject({ kcal: g.kcal, proteinG: g.proteinG, carbsG: g.carbsG, fatG: g.fatG, waterMl: g.waterMl });
    expect([n.bmr, n.tdee]).toEqual([g.bmr, g.tdee]);
  });

  it("la edad es la de hoy", () => {
    expect(bodyNumbers({ ...INPUT, today: "2026-11-09" }).ageYears).toBe(29);
  });

  it("sin gasto medido, el gasto es el de la fórmula (plan 11)", () => {
    expect(bodyNumbers(INPUT)).toMatchObject({ tdee: 2759, formulaTdee: 2759, measured: null });
  });

  it("con el gasto medido, la calculadora y el ritmo salen de ese gasto; el basal y la fórmula quedan (plan 11)", () => {
    const n = bodyNumbers({ ...INPUT, measured: { tdee: 2500, windowDays: 28, confidence: "alta" } });
    expect(n).toMatchObject({ bmr: 1780, tdee: 2500, formulaTdee: 2759, measured: { windowDays: 28, confidence: "alta" } });
    expect(n.byObjective).toEqual({
      bajar: { kcal: 2000, proteinG: 144, carbsG: 230, fatG: 56, waterMl: 2800, weeklyChangeKg: -0.5 },
      bajar_suave: { kcal: 2250, proteinG: 144, carbsG: 277, fatG: 63, waterMl: 2800, weeklyChangeKg: -0.2 },
      mantener: { kcal: 2500, proteinG: 144, carbsG: 326, fatG: 69, waterMl: 2800, weeklyChangeKg: 0 },
      subir: { kcal: 2750, proteinG: 144, carbsG: 373, fatG: 76, waterMl: 2800, weeklyChangeKg: 0.2 },
    });
  });
});
