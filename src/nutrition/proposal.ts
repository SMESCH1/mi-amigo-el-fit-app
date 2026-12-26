import type { Objective } from "@/db/schema";
import { LOW_BMI, weeklyChangeKg, type BodyNumbers } from "@/nutrition/body";
import { FAT_MIN_G_PER_KG, GOAL_BOUNDS } from "@/nutrition/goals";

/**
 * Cuánto pueden alejarse las kcal del gasto con cada objetivo (plan 8, decisión 6): el ajuste de la calculadora
 * (OBJECTIVE_ADJUSTMENTS: −20 %, −10 % y +10 %) con 5 puntos de margen, y mantener, hasta 10 % para cada lado.
 */
export const MAX_KCAL_CHANGE = { bajar: 0.25, bajar_suave: 0.15, mantener: 0.1, subir: 0.15 } as const satisfies Record<Objective, number>;
/** Déficit máximo sobre el gasto. */
export const MAX_DEFICIT = MAX_KCAL_CHANGE.bajar;
/** Superávit máximo sobre el gasto. */
export const MAX_SURPLUS = MAX_KCAL_CHANGE.subir;
export const PROTEIN_MIN_G_PER_KG = 0.8;
export const PROTEIN_MAX_G_PER_KG = 2.5;
/** La proteína no pasa de esta parte de las kcal. */
export const PROTEIN_MAX_KCAL_SHARE = 0.35;
/** La grasa no pasa de esta parte de las kcal. El piso es el de la calculadora (FAT_MIN_G_PER_KG). */
export const FAT_MAX_KCAL_SHARE = 0.4;
/** Piso de los carbohidratos que quedan: la RDA para adultos. */
export const CARBS_MIN_G = 130;
/** Techo de los carbohidratos: el de unas metas guardadas (GOAL_BOUNDS). Más, y "Guardar estas metas" siempre fallaría. */
export const CARBS_MAX_G = GOAL_BOUNDS.carbsG[1];
export const WATER_MIN_ML_PER_KG = 25;
export const WATER_MAX_ML_PER_KG = 50;
/** Techo absoluto de agua por día, para cualquier peso. */
export const WATER_MAX_ML = 5000;

/** Lo que propone Claude. Los carbohidratos no: los calcula el código con lo que queda (plan 8, decisión 7). */
export type ProposalInput = { objective: Objective; kcal: number; proteinG: number; fatG: number; waterMl: number };

/** Una propuesta que pasó los controles, con los carbohidratos y el ritmo calculados por el código. */
export type ProposalGoals = ProposalInput & { carbsG: number; weeklyChangeKg: number };

type Range = { min: number; max: number };
export type ProposalLimits = {
  kcal: Range;
  /** Las kcal de cada objetivo, dentro de `kcal`. null: con IMC menor a 18,5, los objetivos de bajar no van. */
  kcalByObjective: Record<Objective, Range | null>;
  /** Rango por kg. El techo depende también de las kcal (PROTEIN_MAX_KCAL_SHARE). */
  proteinG: Range;
  /** Piso de grasa. El techo depende de las kcal (FAT_MAX_KCAL_SHARE). */
  fatMinG: number;
  /** Los carbohidratos que deja la propuesta. */
  carbsG: Range;
  waterMl: Range;
  /** IMC menor a 18,5: ni déficit ni objetivo de bajar. */
  lowBmi: boolean;
};

/** Los rangos sanos de una propuesta para estos números. Van también en el mensaje a Claude. */
export function proposalLimits(n: BodyNumbers): ProposalLimits {
  const lowBmi = n.bmi < LOW_BMI;
  const kg = n.weightKg;
  const kcal = {
    min: Math.max(n.bmr, Math.round(n.tdee * (1 - MAX_DEFICIT)), lowBmi ? n.tdee : 0),
    max: Math.round(n.tdee * (1 + MAX_SURPLUS)),
  };
  const below = (objective: "bajar" | "bajar_suave") =>
    lowBmi ? null : { min: Math.max(kcal.min, Math.round(n.tdee * (1 - MAX_KCAL_CHANGE[objective]))), max: n.tdee - 1 };
  return {
    kcal,
    kcalByObjective: {
      bajar: below("bajar"),
      bajar_suave: below("bajar_suave"),
      mantener: {
        min: Math.max(kcal.min, Math.round(n.tdee * (1 - MAX_KCAL_CHANGE.mantener))),
        max: Math.min(kcal.max, Math.round(n.tdee * (1 + MAX_KCAL_CHANGE.mantener))),
      },
      subir: { min: n.tdee + 1, max: kcal.max },
    },
    proteinG: { min: Math.round(kg * PROTEIN_MIN_G_PER_KG), max: Math.round(kg * PROTEIN_MAX_G_PER_KG) },
    fatMinG: Math.round(kg * FAT_MIN_G_PER_KG),
    carbsG: { min: CARBS_MIN_G, max: CARBS_MAX_G },
    waterMl: {
      min: Math.min(Math.round(kg * WATER_MIN_ML_PER_KG), WATER_MAX_ML),
      max: Math.min(Math.round(kg * WATER_MAX_ML_PER_KG), WATER_MAX_ML),
    },
    lowBmi,
  };
}

/** Carbohidratos: lo que queda de las kcal después de la proteína y la grasa, ÷ 4 (como la calculadora). */
export function carbsFor(kcal: number, proteinG: number, fatG: number): number {
  return Math.round((kcal - 4 * proteinG - 9 * fatG) / 4);
}

const outside = (value: number, range: Range) => value < range.min || value > range.max;

/**
 * Los controles de una propuesta (plan 8): los rangos sanos, la coherencia entre el objetivo y las kcal, y los
 * carbohidratos que quedan. Devuelve la propuesta completa o el problema, en palabras que sirven para el reintento
 * de Claude y para el mensaje de la acción.
 */
export function checkProposal(p: ProposalInput, n: BodyNumbers): { goals: ProposalGoals } | { problem: string } {
  const limits = proposalLimits(n);
  const fail = (problem: string) => ({ problem });
  const objectiveKcal = limits.kcalByObjective[p.objective];
  if (!objectiveKcal) return fail("con un IMC menor a 18,5 no se proponen metas para bajar de peso");
  if (outside(p.kcal, limits.kcal)) return fail(`las kcal (${p.kcal}) tienen que estar entre ${limits.kcal.min} y ${limits.kcal.max}`);
  if (outside(p.kcal, objectiveKcal)) {
    return fail(`para ${p.objective}, las kcal (${p.kcal}) tienen que estar entre ${objectiveKcal.min} y ${objectiveKcal.max}`);
  }
  if (outside(p.proteinG, limits.proteinG)) {
    return fail(`la proteína (${p.proteinG} g) tiene que estar entre ${limits.proteinG.min} y ${limits.proteinG.max} g`);
  }
  if (p.proteinG * 4 > p.kcal * PROTEIN_MAX_KCAL_SHARE) return fail(`la proteína (${p.proteinG} g) pasa el 35 % de las kcal`);
  if (p.fatG < limits.fatMinG) return fail(`la grasa (${p.fatG} g) tiene que ser de al menos ${limits.fatMinG} g`);
  if (p.fatG * 9 > p.kcal * FAT_MAX_KCAL_SHARE) return fail(`la grasa (${p.fatG} g) pasa el 40 % de las kcal`);
  const carbsG = carbsFor(p.kcal, p.proteinG, p.fatG);
  if (carbsG < limits.carbsG.min) {
    return fail(`los carbohidratos que quedan (${carbsG} g) no llegan a ${limits.carbsG.min} g: bajá la proteína o la grasa, o subí las kcal`);
  }
  if (carbsG > limits.carbsG.max) {
    return fail(`los carbohidratos que quedan (${carbsG} g) pasan los ${limits.carbsG.max} g: subí la proteína o la grasa, o bajá las kcal`);
  }
  if (outside(p.waterMl, limits.waterMl)) {
    return fail(`el agua (${p.waterMl} ml) tiene que estar entre ${limits.waterMl.min} y ${limits.waterMl.max} ml`);
  }
  return { goals: { ...p, carbsG, weeklyChangeKg: weeklyChangeKg(p.kcal, n.tdee) } };
}
