import type { ActivityLevel, Objective, Sex } from "@/db/schema";
import type { TdeeConfidence } from "@/nutrition/adaptive-tdee";
import { ACTIVITY_FACTORS, ageOn, calculateGoals, goalsFromTdee, OBJECTIVE_ADJUSTMENTS } from "@/nutrition/goals";
import { round1 } from "@/nutrition/macros";

/** Categorías del IMC de la OMS para adultos. */
export const BMI_CATEGORIES = ["bajo_peso", "normal", "sobrepeso", "obesidad_1", "obesidad_2", "obesidad_3"] as const;
export type BmiCategory = (typeof BMI_CATEGORIES)[number];

/** Debajo de esto, la OMS habla de bajo peso: el asistente no propone bajar y sugiere consultar (plan 8). */
export const LOW_BMI = 18.5;

/** kcal por kg de peso corporal: la aproximación habitual para estimar el ritmo (backlog, TDEE adaptativo). */
export const KCAL_PER_KG = 7700;

/** Los cuatro objetivos, sin importar valores de @/db/schema: las claves de OBJECTIVE_ADJUSTMENTS. */
const OBJECTIVE_LIST = Object.keys(OBJECTIVE_ADJUSTMENTS) as Objective[];

/** IMC con un decimal: kg / m². */
export function bmi(weightKg: number, heightCm: number): number {
  const meters = heightCm / 100;
  return round1(weightKg / (meters * meters));
}

/** Cortes de la OMS sobre el IMC ya redondeado, así la categoría coincide con el número que se muestra. */
export function bmiCategory(value: number): BmiCategory {
  if (value < LOW_BMI) return "bajo_peso";
  if (value < 25) return "normal";
  if (value < 30) return "sobrepeso";
  if (value < 35) return "obesidad_1";
  if (value < 40) return "obesidad_2";
  return "obesidad_3";
}

/** Cambio de peso esperado por semana, en kg y con un decimal: negativo si baja. */
export function weeklyChangeKg(kcal: number, tdee: number): number {
  return round1(((kcal - tdee) * 7) / KCAL_PER_KG) || 0;
}

/** Lo que hace falta para los números del asistente: el perfil, el último peso y la fecha de hoy. */
export type BodyInput = {
  sex: Sex;
  birthDate: string;
  heightCm: number;
  activityLevel: ActivityLevel;
  objective: Objective;
  weightKg: number;
  today: string;
  /** El gasto medido con el registro (plan 11), si hay datos. Reemplaza al de la fórmula en la calculadora y el ritmo. */
  measured?: MeasuredTdee;
};

/** El gasto medido con el peso y lo registrado (plan 11), y con qué datos se midió. */
export type MeasuredTdee = { tdee: number; windowDays: number; confidence: TdeeConfidence };

/** Las metas de la calculadora (spec, sección 7) para un objetivo, con el ritmo esperado. */
export type ObjectiveGoals = {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl: number;
  weeklyChangeKg: number;
};

/** Los números que calcula el código antes de la charla (plan 8). Claude los recibe como datos; no los calcula. */
export type BodyNumbers = {
  today: string;
  sex: Sex;
  ageYears: number;
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  activityFactor: number;
  /** El objetivo del perfil. */
  objective: Objective;
  bmi: number;
  bmiCategory: BmiCategory;
  bmr: number;
  /** El gasto que vale: el medido si hay (plan 11) y, si no, el de la fórmula. Los límites y la calculadora usan este. */
  tdee: number;
  /** El gasto de la fórmula (basal × actividad). Igual a `tdee` sin gasto medido. */
  formulaTdee: number;
  /** Con qué datos se midió el gasto, o null si `tdee` es el de la fórmula. */
  measured: { windowDays: number; confidence: TdeeConfidence } | null;
  byObjective: Record<Objective, ObjectiveGoals>;
};

/**
 * Edad, IMC, basal, gasto y las metas de la calculadora para cada objetivo, con las funciones de la app. Con el gasto
 * medido (plan 11), la calculadora arranca de ese gasto; el basal sigue siendo el de Mifflin-St Jeor.
 */
export function bodyNumbers(input: BodyInput): BodyNumbers {
  const ageYears = ageOn(input.birthDate, input.today);
  const base = { sex: input.sex, ageYears, heightCm: input.heightCm, weightKg: input.weightKg, activity: input.activityLevel };
  const reference = calculateGoals({ ...base, objective: input.objective });
  const measured = input.measured ?? null;
  const tdee = measured?.tdee ?? reference.tdee;
  const byObjective = {} as Record<Objective, ObjectiveGoals>;
  for (const objective of OBJECTIVE_LIST) {
    const g = measured ? goalsFromTdee({ tdee, weightKg: input.weightKg, objective }) : calculateGoals({ ...base, objective });
    byObjective[objective] = {
      kcal: g.kcal,
      proteinG: g.proteinG,
      carbsG: g.carbsG,
      fatG: g.fatG,
      waterMl: g.waterMl,
      weeklyChangeKg: weeklyChangeKg(g.kcal, tdee),
    };
  }
  const value = bmi(input.weightKg, input.heightCm);
  return {
    today: input.today,
    sex: input.sex,
    ageYears,
    heightCm: input.heightCm,
    weightKg: input.weightKg,
    activityLevel: input.activityLevel,
    activityFactor: ACTIVITY_FACTORS[input.activityLevel],
    objective: input.objective,
    bmi: value,
    bmiCategory: bmiCategory(value),
    bmr: reference.bmr,
    tdee,
    formulaTdee: reference.tdee,
    measured: measured ? { windowDays: measured.windowDays, confidence: measured.confidence } : null,
    byObjective,
  };
}
