import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { logWeight } from "@/body/service";
import {
  calculateGoalsFor, getBodyNumbers, getBodyNumbersWithEstimate, getGoalsForDate, getProfile, saveGoals, saveProfile,
} from "@/profile/service";
import type { ActivityLevel, GoalSource, Objective, Sex } from "@/db/schema";
import { testDb } from "@/test/db";
import { makeTdeeHistory } from "@/test/factories";

const PROFILE = {
  sex: "hombre" as const,
  birthDate: "1996-11-10",
  heightCm: 180,
  activityLevel: "moderada" as const,
  objective: "bajar" as const,
};

const GOALS = { kcal: 2000, proteinG: 144, carbsG: 220, fatG: 60, waterMl: 2800, source: "calculated" as const };

describe("perfil", () => {
  it("empieza vacío y guarda una sola fila", () => {
    const db = testDb();
    expect(getProfile(db)).toBeUndefined();
    saveProfile(db, PROFILE);
    saveProfile(db, { ...PROFILE, objective: "mantener" });
    expect(getProfile(db)).toMatchObject({ objective: "mantener", heightCm: 180 });
    expect(db.get<{ n: number }>(sql`SELECT count(*) AS n FROM profile`)?.n).toBe(1);
  });

  it("valida fecha de nacimiento y altura", () => {
    const db = testDb();
    expect(() => saveProfile(db, { ...PROFILE, birthDate: "1996-13-01" })).toThrow("Fecha de nacimiento inválida");
    expect(() => saveProfile(db, { ...PROFILE, heightCm: 40 })).toThrow("La altura tiene que estar entre 100 y 250 cm");
  });

  it("calcula las metas con la edad a la fecha pedida", () => {
    expect(calculateGoalsFor(PROFILE, 80, "2026-11-10")).toMatchObject({ bmr: 1780, kcal: 2207, proteinG: 144 });
  });
});

describe("metas con vigencia", () => {
  it("devuelve la meta que regía cada día", () => {
    const db = testDb();
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-01", kcal: 2000 });
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-10", kcal: 1800, source: "manual" });
    expect(getGoalsForDate(db, "2026-10-31")).toBeUndefined();
    expect(getGoalsForDate(db, "2026-11-05")?.kcal).toBe(2000);
    expect(getGoalsForDate(db, "2026-11-10")).toMatchObject({ kcal: 1800, source: "manual" });
    expect(getGoalsForDate(db, "2026-12-01")?.kcal).toBe(1800);
  });

  it("guardar dos veces el mismo día reemplaza la meta", () => {
    const db = testDb();
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-10" });
    saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-10", kcal: 1900 });
    expect(getGoalsForDate(db, "2026-11-10")?.kcal).toBe(1900);
    expect(db.get<{ n: number }>(sql`SELECT count(*) AS n FROM goals`)?.n).toBe(1);
  });

  it("rechaza valores que no son enteros no negativos", () => {
    const db = testDb();
    expect(() => saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-10", kcal: 1800.5 })).toThrow(
      "Valor inválido en kcal",
    );
  });
});

describe("validación en runtime", () => {
  it("rechaza sexo, actividad y objetivo inválidos", () => {
    const db = testDb();
    expect(() => saveProfile(db, { ...PROFILE, sex: "otro" as Sex })).toThrow("Sexo inválido: otro");
    expect(() => saveProfile(db, { ...PROFILE, activityLevel: "x" as ActivityLevel })).toThrow("Nivel de actividad inválido: x");
    expect(() => saveProfile(db, { ...PROFILE, objective: "x" as Objective })).toThrow("Objetivo inválido: x");
  });

  it("rechaza altura no numérica y edades absurdas", () => {
    const db = testDb();
    expect(() => saveProfile(db, { ...PROFILE, heightCm: Number.NaN })).toThrow("La altura tiene que estar entre 100 y 250 cm");
    expect(() => saveProfile(db, { ...PROFILE, birthDate: "2016-11-11" }, "2026-11-10")).toThrow(
      "La edad tiene que estar entre 10 y 120 años",
    );
    expect(() => saveProfile(db, { ...PROFILE, birthDate: "2099-01-01" })).toThrow("La edad tiene que estar entre 10 y 120 años");
    expect(() => saveProfile(db, { ...PROFILE, birthDate: "1800-01-01" })).toThrow("La edad tiene que estar entre 10 y 120 años");
  });

  it("rechaza metas fuera de rango y origen inválido", () => {
    const db = testDb();
    expect(() => saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-10", kcal: 50000 })).toThrow("Valor inválido en kcal");
    expect(() => saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-10", proteinG: -1 })).toThrow("Valor inválido en proteinG");
    expect(() => saveGoals(db, { ...GOALS, effectiveFrom: "2026-11-10", source: "x" as GoalSource })).toThrow("Origen de metas inválido: x");
  });

  it("valida fechas y peso en las consultas", () => {
    const db = testDb();
    expect(() => getGoalsForDate(db, "2026-1-5")).toThrow("Fecha inválida");
    expect(() => calculateGoalsFor(PROFILE, 0, "2026-11-10")).toThrow("El peso tiene que estar entre 20 y 400 kg");
    expect(() => calculateGoalsFor(PROFILE, 80, "hoy")).toThrow("Fecha inválida");
  });
});

describe("getBodyNumbers (plan 8)", () => {
  it("sin perfil o sin peso hasta hoy, null", () => {
    const db = testDb();
    expect(getBodyNumbers(db, "2026-11-13")).toBeNull();
    saveProfile(db, PROFILE, "2026-11-13");
    expect(getBodyNumbers(db, "2026-11-13")).toBeNull();
    logWeight(db, "2026-11-14", 80);
    expect(getBodyNumbers(db, "2026-11-13")).toBeNull();
  });

  it("con el perfil y el último peso hasta hoy", () => {
    const db = testDb();
    saveProfile(db, PROFILE, "2026-11-13");
    logWeight(db, "2026-11-01", 83);
    logWeight(db, "2026-11-12", 80);
    logWeight(db, "2026-11-20", 79);
    expect(getBodyNumbers(db, "2026-11-13")).toMatchObject({ weightKg: 80, ageYears: 30, bmr: 1780, tdee: 2759, objective: "bajar" });
    expect(() => getBodyNumbers(db, "hoy")).toThrow("Fecha inválida");
  });
});

describe("gasto medido (plan 11)", () => {
  const TODAY = "2026-11-13";

  it("sin 6 semanas de pesajes, los números usan la fórmula y el estimado dice qué falta", () => {
    const db = testDb();
    saveProfile(db, PROFILE, TODAY);
    logWeight(db, TODAY, 80);
    const result = getBodyNumbersWithEstimate(db, TODAY);
    expect(result?.numbers).toMatchObject({ tdee: 2759, formulaTdee: 2759, measured: null });
    expect(result?.estimate).toMatchObject({ status: "faltan_datos", daysMissing: 42 });
  });

  it("con 6 semanas de pesajes y 4 de comidas, el gasto medido reemplaza al de la fórmula", () => {
    const db = testDb();
    saveProfile(db, PROFILE, TODAY);
    makeTdeeHistory(db, { today: TODAY, kcal: 2400 });
    expect(getBodyNumbers(db, TODAY)).toMatchObject({
      bmr: 1780, tdee: 2400, formulaTdee: 2759, measured: { windowDays: 28, confidence: "alta" },
      byObjective: { bajar: { kcal: 1920 } },
    });
  });

  it("un gasto que no cierra (menos que el basal) no se usa: queda la fórmula", () => {
    const db = testDb();
    saveProfile(db, PROFILE, TODAY);
    makeTdeeHistory(db, { today: TODAY, kcal: 1500 });
    const result = getBodyNumbersWithEstimate(db, TODAY);
    expect(result?.numbers).toMatchObject({ tdee: 2759, measured: null });
    expect(result?.estimate).toEqual({ status: "no_cierra", tdee: 1500, bmr: 1780, reason: "bajo" });
  });
});
