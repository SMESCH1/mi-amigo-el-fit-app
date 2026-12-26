import { describe, expect, it } from "vitest";
import { logWeight } from "@/body/service";
import { saveGoals, saveProfile } from "@/profile/service";
import { testDb } from "@/test/db";
import { makeTdeeHistory } from "@/test/factories";
import { getMetasView, goalsSourceFor } from "@/ui/view-models/metas";

const TODAY = "2026-11-10";
const PROFILE = {
  sex: "hombre" as const,
  birthDate: "1996-11-10",
  heightCm: 180,
  activityLevel: "moderada" as const,
  objective: "bajar" as const,
};

describe("getMetasView", () => {
  it("sin perfil ni peso no hay sugerencia", () => {
    expect(getMetasView(testDb(), TODAY)).toEqual({
      today: TODAY, profile: null, weightKg: null, latestWeightDate: null, suggestion: null, current: null, measured: null,
    });
  });

  it("con 6 semanas de registro, el gasto medido al lado de la fórmula (plan 11); la sugerencia sigue con la fórmula", () => {
    const db = testDb();
    saveProfile(db, PROFILE, TODAY);
    makeTdeeHistory(db, { today: TODAY, kcal: 2400 });
    const view = getMetasView(db, TODAY);
    expect(view.measured).toEqual({ tdee: 2400, formulaTdee: 2759 });
    expect(view.suggestion).toMatchObject({ tdee: 2759, kcal: 2207 });
  });

  it("con perfil y peso calcula la sugerencia con el último peso", () => {
    const db = testDb();
    saveProfile(db, PROFILE, TODAY);
    logWeight(db, "2026-11-01", 81);
    logWeight(db, "2026-11-09", 80);
    const view = getMetasView(db, TODAY);
    expect(view.profile).toEqual(PROFILE);
    expect(view.weightKg).toBe(80);
    expect(view.latestWeightDate).toBe("2026-11-09");
    expect(view.suggestion).toEqual({
      bmr: 1780, tdee: 2759, kcal: 2207, proteinG: 144, fatG: 61, carbsG: 271, waterMl: 2800,
      belowBmr: false, macrosExceedKcal: false,
    });
    expect(view.current).toBeNull();
  });

  it("muestra las metas vigentes hoy, sin id ni origen", () => {
    const db = testDb();
    saveGoals(db, { effectiveFrom: "2026-11-01", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" });
    expect(getMetasView(db, TODAY).current).toEqual({ kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500 });
  });
});

describe("goalsSourceFor", () => {
  const suggestion = {
    bmr: 1780, tdee: 2759, kcal: 2207, proteinG: 144, fatG: 61, carbsG: 271, waterMl: 2800,
    belowBmr: false, macrosExceedKcal: false,
  };
  const same = { kcal: 2207, proteinG: 144, carbsG: 271, fatG: 61, waterMl: 2800 };

  it("calculated si coincide con la sugerencia", () => {
    expect(goalsSourceFor(same, suggestion)).toBe("calculated");
  });

  it("manual si se tocó algún valor o no hay sugerencia", () => {
    expect(goalsSourceFor({ ...same, waterMl: 3000 }, suggestion)).toBe("manual");
    expect(goalsSourceFor(same, null)).toBe("manual");
  });
});
