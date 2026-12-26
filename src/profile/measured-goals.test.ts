import { describe, expect, it } from "vitest";
import { logWeight } from "@/body/service";
import { applyMeasuredGoals, measuredGoalsState } from "@/profile/measured-goals";
import { getGoalsForDate, saveGoals } from "@/profile/service";
import { testDb } from "@/test/db";
import { makeBodyProfile, makeTdeeHistory } from "@/test/factories";

const TODAY = "2026-11-13";
/** Hombre de 30 años, 180 cm y 80 kg, bajar suave: basal 1780 y gasto de la fórmula 2759 (makeBodyProfile). */
function setup(kcal: number, objective?: "bajar" | "mantener") {
  const db = testDb();
  makeBodyProfile(db, { today: TODAY, objective });
  makeTdeeHistory(db, { today: TODAY, kcal });
  return db;
}
/** Con 2400 kcal y peso estable, el gasto medido es 2400: bajar suave (−10 %) da 2160 kcal. */
const PROPOSED = { objective: "bajar_suave", kcal: 2160, proteinG: 144, carbsG: 261, fatG: 60, waterMl: 2800 };

describe("measuredGoalsState", () => {
  it("sin perfil o sin peso, nada; sin 6 semanas de datos, qué falta", () => {
    expect(measuredGoalsState(testDb(), TODAY)).toEqual({ status: "sin_perfil" });
    const db = testDb();
    makeBodyProfile(db, { today: TODAY });
    expect(measuredGoalsState(db, TODAY)).toMatchObject({ status: "faltan_datos", daysMissing: 42 });
  });

  it("si difiere de la fórmula en más de 150 kcal, propone la calculadora con ese gasto y el mismo objetivo", () => {
    expect(measuredGoalsState(setup(2400), TODAY)).toEqual({
      status: "ok",
      tdee: 2400,
      formulaTdee: 2759,
      intakeKcal: 2400,
      trendChangeKg: 0,
      windowDays: 28,
      completeDays: 28,
      lowDays: 0,
      highDays: 0,
      weighIns: 28,
      daysSinceWeighIn: 0,
      confidence: "alta",
      adjust: { kind: "proponer", goals: PROPOSED },
    });
  });

  it("a 150 kcal o menos de la fórmula, no propone nada", () => {
    expect(measuredGoalsState(setup(2700), TODAY)).toMatchObject({ status: "ok", tdee: 2700, adjust: { kind: "cerca" } });
  });

  it("cerca de la fórmula, pero con metas de un gasto medido de antes, lejos de las de hoy: propone (H28)", () => {
    // Hace un mes se usó un gasto medido de 2400 (2160 para bajar suave). Hoy da 2700, a 59 de la fórmula: 2430.
    const db = setup(2700);
    saveGoals(db, { effectiveFrom: "2026-10-13", ...PROPOSED, source: "calculated" });
    expect(measuredGoalsState(db, TODAY)).toMatchObject({ tdee: 2700, adjust: { kind: "proponer", goals: { objective: "bajar_suave", kcal: 2430 } } });
    // Con las metas a 150 o menos de las que daría, alcanza con la fórmula.
    const near = setup(2700);
    saveGoals(near, { effectiveFrom: "2026-10-13", ...PROPOSED, kcal: 2290, source: "manual" });
    expect(measuredGoalsState(near, TODAY)).toMatchObject({ adjust: { kind: "cerca" } });
  });

  it("un pesaje mal escrito (28,5 ayer) casi no mueve el gasto y no ofrece Usar este gasto (H27)", () => {
    // Sin el arreglo daba unas 3975 kcal y proponía metas con ese gasto.
    const db = setup(2700);
    logWeight(db, "2026-11-12", 28.5);
    const state = measuredGoalsState(db, TODAY);
    expect(state).toMatchObject({ status: "ok", adjust: { kind: "cerca" } });
    expect(state.status === "ok" && state.tdee - 2700).toBeLessThan(100);
  });

  it("dice desde cuándo no hay pesajes: sin uno en los últimos 3 días, la confianza es media (H31)", () => {
    const db = setup(2400);
    expect(measuredGoalsState(db, "2026-11-15")).toMatchObject({ status: "ok", daysSinceWeighIn: 2, confidence: "alta" });
    expect(measuredGoalsState(db, "2026-11-16")).toMatchObject({ status: "ok", daysSinceWeighIn: 3, confidence: "media" });
  });

  it("con las metas de hoy a menos de 50 kcal de las que daría, ya están al día", () => {
    const db = setup(2400);
    saveGoals(db, { effectiveFrom: "2026-11-01", ...PROPOSED, kcal: 2180, source: "manual" });
    expect(measuredGoalsState(db, TODAY)).toMatchObject({ adjust: { kind: "al_dia" } });
  });

  it("si la calculadora con ese gasto no pasa los rangos sanos, lo dice y no propone", () => {
    // Bajar (−20 %) sobre 2000 da 1600, menos que el basal (1780).
    expect(measuredGoalsState(setup(2000, "bajar"), TODAY)).toMatchObject({
      adjust: { kind: "fuera_de_rango", problem: "las kcal (1600) tienen que estar entre 1780 y 2300" },
    });
  });

  it("un gasto menor que el basal no cierra", () => {
    expect(measuredGoalsState(setup(1500), TODAY)).toEqual({ status: "no_cierra", tdee: 1500, bmr: 1780, reason: "bajo" });
  });
});

describe("applyMeasuredGoals", () => {
  it("deja vigentes desde hoy las metas propuestas, con origen calculado; después, ya están al día", () => {
    const db = setup(2400);
    applyMeasuredGoals(db, { today: TODAY, expectedKcal: 2160 });
    expect(getGoalsForDate(db, TODAY)).toMatchObject({ effectiveFrom: TODAY, kcal: 2160, proteinG: 144, carbsG: 261, fatG: 60, waterMl: 2800, source: "calculated" });
    expect(measuredGoalsState(db, TODAY)).toMatchObject({ adjust: { kind: "al_dia" } });
    expect(() => applyMeasuredGoals(db, { today: TODAY, expectedKcal: 2160 })).toThrow("Tus metas ya usan este gasto");
  });

  it("si las kcal no son las que vio el usuario, el gasto cambió: no guarda", () => {
    const db = setup(2400);
    expect(() => applyMeasuredGoals(db, { today: TODAY, expectedKcal: 2100 })).toThrow("El gasto estimado cambió");
    expect(getGoalsForDate(db, TODAY)).toBeUndefined();
  });

  it("sin gasto medido, cerca de la fórmula o fuera de rango, no guarda", () => {
    const missing = testDb();
    makeBodyProfile(missing, { today: TODAY });
    expect(() => applyMeasuredGoals(missing, { today: TODAY, expectedKcal: 2160 })).toThrow("Todavía no hay un gasto estimado");
    expect(() => applyMeasuredGoals(setup(2700), { today: TODAY, expectedKcal: 2430 })).toThrow("cerca del de la fórmula");
    expect(() => applyMeasuredGoals(setup(2000, "bajar"), { today: TODAY, expectedKcal: 1600 })).toThrow("rangos sanos");
  });
});
