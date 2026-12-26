import { inTransaction, type Db } from "@/db/client";
import type { Objective } from "@/db/schema";
import type { TdeeConfidence, TdeeMismatch, TdeeRequirements } from "@/nutrition/adaptive-tdee";
import type { BodyNumbers } from "@/nutrition/body";
import { checkProposal } from "@/nutrition/proposal";
import { getBodyNumbersWithEstimate, getGoalsForDate, saveGoals, type Goals } from "@/profile/service";

/** Con más diferencia que esto entre el gasto medido y la fórmula se ofrece "Usar este gasto" (plan 11, decisión 7). */
export const MEASURED_DIFF_KCAL = 150;
/** Si las kcal de hoy ya están a menos de esto de las que daría el gasto medido, no se ofrece cambiarlas. */
export const GOALS_CHANGE_MIN_KCAL = 50;

/** Las metas que deja "Usar este gasto": la calculadora sobre el gasto medido, con el objetivo del perfil. */
export type MeasuredGoals = { objective: Objective; kcal: number; proteinG: number; carbsG: number; fatG: number; waterMl: number };

/**
 * Qué se ofrece con el gasto medido, en este orden (revisión del plan 11, H28):
 * - al_dia: las kcal de hoy ya están a menos de 50 de las que daría;
 * - cerca: está a 150 kcal o menos de la fórmula, y no hay metas o están a 150 o menos de las que daría;
 * - fuera_de_rango: la calculadora con ese gasto no pasa los rangos sanos del plan 8 (checkProposal);
 * - proponer: las metas nuevas, para el botón.
 */
export type MeasuredAdjust =
  | { kind: "cerca" }
  | { kind: "al_dia" }
  | { kind: "fuera_de_rango"; problem: string }
  | { kind: "proponer"; goals: MeasuredGoals };

/** Lo que muestra la tarjeta "Gasto estimado" de Progreso. Sin filas de la base. */
export type MeasuredGoalsState =
  | { status: "sin_perfil" }
  | { status: "faltan_datos"; requirements: TdeeRequirements; daysMissing: number }
  | { status: "no_cierra"; tdee: number; bmr: number; reason: TdeeMismatch }
  | {
      status: "ok";
      tdee: number;
      formulaTdee: number;
      intakeKcal: number;
      trendChangeKg: number;
      windowDays: number;
      completeDays: number;
      lowDays: number;
      highDays: number;
      weighIns: number;
      daysSinceWeighIn: number;
      confidence: TdeeConfidence;
      adjust: MeasuredAdjust;
    };

function adjustFor(db: Db, numbers: BodyNumbers): MeasuredAdjust {
  const objective = numbers.objective;
  const g = numbers.byObjective[objective];
  const current = getGoalsForDate(db, numbers.today);
  const currentDiff = current ? Math.abs(current.kcal - g.kcal) : null;
  if (currentDiff !== null && currentDiff < GOALS_CHANGE_MIN_KCAL) return { kind: "al_dia" };
  // Cerca de la fórmula no alcanza: las metas vigentes pueden venir de un gasto medido de antes, lejos del de hoy (H28).
  const nearFormula = Math.abs(numbers.tdee - numbers.formulaTdee) <= MEASURED_DIFF_KCAL;
  if (nearFormula && (currentDiff === null || currentDiff <= MEASURED_DIFF_KCAL)) return { kind: "cerca" };
  const checked = checkProposal({ objective, kcal: g.kcal, proteinG: g.proteinG, fatG: g.fatG, waterMl: g.waterMl }, numbers);
  if ("problem" in checked) return { kind: "fuera_de_rango", problem: checked.problem };
  const { kcal, proteinG, carbsG, fatG, waterMl } = checked.goals;
  return { kind: "proponer", goals: { objective, kcal, proteinG, carbsG, fatG, waterMl } };
}

/** El gasto medido de hoy y qué hacer con él (plan 11). */
export function measuredGoalsState(db: Db, today: string): MeasuredGoalsState {
  const data = getBodyNumbersWithEstimate(db, today);
  if (!data) return { status: "sin_perfil" };
  const { numbers, estimate } = data;
  if (estimate.status === "faltan_datos") {
    return { status: "faltan_datos", requirements: estimate.requirements, daysMissing: estimate.daysMissing };
  }
  if (estimate.status === "no_cierra") return estimate;
  return {
    status: "ok",
    tdee: estimate.tdee,
    formulaTdee: numbers.formulaTdee,
    intakeKcal: estimate.intakeKcal,
    trendChangeKg: estimate.trendChangeKg,
    windowDays: estimate.windowDays,
    completeDays: estimate.completeDays,
    lowDays: estimate.lowDays,
    highDays: estimate.highDays,
    weighIns: estimate.weighIns,
    daysSinceWeighIn: estimate.daysSinceWeighIn,
    confidence: estimate.confidence,
    adjust: adjustFor(db, numbers),
  };
}

/**
 * "Usar este gasto" (plan 11): las metas de la calculadora sobre el gasto medido, con el mismo objetivo, quedan
 * vigentes desde hoy. Todo se recalcula acá; del formulario sale solo `expectedKcal`, las kcal que vio el usuario: si el
 * gasto cambió desde entonces (un pesaje nuevo, una comida cargada), no se guarda. Nunca se cambian solas.
 */
export function applyMeasuredGoals(db: Db, input: { today: string; expectedKcal: number }): Goals {
  return inTransaction(db, () => {
    const state = measuredGoalsState(db, input.today);
    if (state.status !== "ok") throw new Error("Todavía no hay un gasto estimado para usar");
    const { adjust } = state;
    if (adjust.kind === "cerca") throw new Error("El gasto estimado está cerca del de la fórmula: no hace falta cambiar las metas");
    if (adjust.kind === "al_dia") throw new Error("Tus metas ya usan este gasto");
    if (adjust.kind === "fuera_de_rango") throw new Error(`Con este gasto, las metas no entran en los rangos sanos: ${adjust.problem}`);
    if (adjust.goals.kcal !== input.expectedKcal) throw new Error("El gasto estimado cambió: mirá el número nuevo antes de usarlo");
    const { kcal, proteinG, carbsG, fatG, waterMl } = adjust.goals;
    return saveGoals(db, { effectiveFrom: input.today, kcal, proteinG, carbsG, fatG, waterMl, source: "calculated" });
  });
}
