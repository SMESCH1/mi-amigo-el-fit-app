import { describe, expect, it } from "vitest";
import { ACTIVITY_FACTORS, ageOn, bmrMifflin, calculateGoals, goalsFromTdee } from "@/nutrition/goals";

describe("ageOn", () => {
  it("cuenta años cumplidos", () => {
    expect(ageOn("1995-11-10", "2026-11-10")).toBe(31);
    expect(ageOn("1995-11-11", "2026-11-10")).toBe(30);
    expect(ageOn("1996-02-29", "2026-02-28")).toBe(29);
  });
});

describe("bmrMifflin", () => {
  it("suma 5 en hombres y resta 161 en mujeres", () => {
    expect(bmrMifflin({ sex: "hombre", weightKg: 80, heightCm: 180, ageYears: 30 })).toBe(1780);
    expect(bmrMifflin({ sex: "mujer", weightKg: 60, heightCm: 165, ageYears: 25 })).toBe(1345.25);
  });
});

describe("calculateGoals", () => {
  it("hombre, actividad moderada, bajar", () => {
    expect(
      calculateGoals({ sex: "hombre", ageYears: 30, heightCm: 180, weightKg: 80, activity: "moderada", objective: "bajar" }),
    ).toEqual({
      bmr: 1780, tdee: 2759, kcal: 2207, proteinG: 144, fatG: 61, carbsG: 271, waterMl: 2800,
      belowBmr: false, macrosExceedKcal: false,
    });
  });

  it("mujer, sedentaria, mantener", () => {
    expect(
      calculateGoals({ sex: "mujer", ageYears: 25, heightCm: 165, weightKg: 60, activity: "sedentaria", objective: "mantener" }),
    ).toEqual({
      bmr: 1345, tdee: 1614, kcal: 1614, proteinG: 108, fatG: 45, carbsG: 194, waterMl: 2100,
      belowBmr: false, macrosExceedKcal: false,
    });
  });

  it("aplica el piso de grasa y avisa si la meta queda debajo del basal", () => {
    expect(
      calculateGoals({ sex: "hombre", ageYears: 50, heightCm: 170, weightKg: 120, activity: "sedentaria", objective: "bajar" }),
    ).toEqual({
      bmr: 2018, tdee: 2421, kcal: 1937, proteinG: 216, fatG: 72, carbsG: 106, waterMl: 4200,
      belowBmr: true, macrosExceedKcal: false,
    });
  });

  it("avisa si la proteína y el piso de grasa ya superan la meta de kcal", () => {
    // 4·360 + 9·120 = 2520 kcal solo de proteína y grasa, contra una meta de 2329: los carbohidratos se recortan a 0.
    expect(
      calculateGoals({ sex: "mujer", ageYears: 70, heightCm: 150, weightKg: 200, activity: "sedentaria", objective: "bajar" }),
    ).toEqual({
      bmr: 2427, tdee: 2912, kcal: 2329, proteinG: 360, fatG: 120, carbsG: 0, waterMl: 7000,
      belowBmr: true, macrosExceedKcal: true,
    });
  });
});

describe("goalsFromTdee (plan 11)", () => {
  it("la calculadora sobre cualquier gasto: el ajuste del objetivo, la proteína, la grasa, lo que queda y el agua", () => {
    expect(goalsFromTdee({ tdee: 2500, weightKg: 80, objective: "mantener" })).toEqual({
      kcal: 2500, proteinG: 144, fatG: 69, carbsG: 326, waterMl: 2800, macrosExceedKcal: false,
    });
    expect(goalsFromTdee({ tdee: 2500, weightKg: 80, objective: "bajar" })).toMatchObject({ kcal: 2000, fatG: 56, carbsG: 230 });
  });

  it("calculateGoals es goalsFromTdee sobre el gasto de la fórmula, sin redondear", () => {
    const input = { sex: "mujer" as const, ageYears: 41, heightCm: 163, weightKg: 61.3, activity: "ligera" as const, objective: "bajar_suave" as const };
    const tdee = bmrMifflin(input) * ACTIVITY_FACTORS.ligera;
    expect(calculateGoals(input)).toMatchObject(goalsFromTdee({ tdee, weightKg: 61.3, objective: "bajar_suave" }));
  });
});
