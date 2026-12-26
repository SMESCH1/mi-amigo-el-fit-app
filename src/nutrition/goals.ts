import type { ActivityLevel, Objective, Sex } from "@/db/schema";

export const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentaria: 1.2,
  ligera: 1.375,
  moderada: 1.55,
  alta: 1.725,
  muy_alta: 1.9,
};

export const OBJECTIVE_ADJUSTMENTS: Record<Objective, number> = {
  bajar: -0.2,
  bajar_suave: -0.1,
  mantener: 0,
  subir: 0.1,
};

export const PROTEIN_G_PER_KG = 1.8;
export const FAT_KCAL_SHARE = 0.25;
export const FAT_MIN_G_PER_KG = 0.6;
export const WATER_ML_PER_KG = 35;

/** Los topes de unas metas guardadas: los de saveGoals y goalsSchema. También los mira checkProposal (plan 8). */
export const GOAL_BOUNDS = {
  kcal: [1, 10000],
  proteinG: [0, 1000],
  carbsG: [0, 1000],
  fatG: [0, 1000],
  waterMl: [0, 10000],
} as const;

export type GoalInput = {
  sex: Sex;
  ageYears: number;
  heightCm: number;
  weightKg: number;
  activity: ActivityLevel;
  objective: Objective;
};

export type GoalBreakdown = {
  bmr: number;
  tdee: number;
  kcal: number;
  proteinG: number;
  fatG: number;
  carbsG: number;
  waterMl: number;
  /** La meta de kcal quedó debajo del metabolismo basal: la app avisa, no bloquea. */
  belowBmr: boolean;
  /** La proteína y el piso de grasa ya superan la meta de kcal: los carbohidratos quedaron en 0 y los macros suman más que la meta. */
  macrosExceedKcal: boolean;
};

export function ageOn(birthDate: string, onDate: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = onDate.split("-").map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age;
}

export function bmrMifflin(input: Pick<GoalInput, "sex" | "weightKg" | "heightCm" | "ageYears">): number {
  const base = 10 * input.weightKg + 6.25 * input.heightCm - 5 * input.ageYears;
  return input.sex === "hombre" ? base + 5 : base - 161;
}

/** Las metas que arma la calculadora sobre un gasto. */
export type TdeeGoals = Omit<GoalBreakdown, "bmr" | "tdee" | "belowBmr">;

/**
 * La calculadora desde el gasto (spec, sección 7): el ajuste del objetivo, la proteína y el agua por kg, la grasa y los
 * carbohidratos que quedan. La usan la fórmula (calculateGoals) y el gasto medido con el registro (plan 11).
 */
export function goalsFromTdee(input: { tdee: number; weightKg: number; objective: Objective }): TdeeGoals {
  const kcal = Math.round(input.tdee * (1 + OBJECTIVE_ADJUSTMENTS[input.objective]));
  const proteinG = Math.round(PROTEIN_G_PER_KG * input.weightKg);
  const fatG = Math.round(Math.max((FAT_KCAL_SHARE * kcal) / 9, FAT_MIN_G_PER_KG * input.weightKg));
  const rawCarbsG = (kcal - 4 * proteinG - 9 * fatG) / 4;
  return {
    kcal,
    proteinG,
    fatG,
    carbsG: Math.max(0, Math.round(rawCarbsG)),
    waterMl: Math.round(WATER_ML_PER_KG * input.weightKg),
    macrosExceedKcal: Math.round(rawCarbsG) < 0,
  };
}

export function calculateGoals(input: GoalInput): GoalBreakdown {
  const bmr = bmrMifflin(input);
  const tdee = bmr * ACTIVITY_FACTORS[input.activity];
  // El gasto sin redondear, como siempre: redondearlo antes podría mover 1 kcal la meta.
  const goals = goalsFromTdee({ tdee, weightKg: input.weightKg, objective: input.objective });
  return { bmr: Math.round(bmr), tdee: Math.round(tdee), ...goals, belowBmr: goals.kcal < bmr };
}
