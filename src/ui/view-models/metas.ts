import "server-only";
import { latestWeight } from "@/body/service";
import type { Db } from "@/db/client";
import type { GoalSource } from "@/db/schema";
import type { GoalBreakdown } from "@/nutrition/goals";
import { calculateGoalsFor, getBodyNumbers, getGoalsForDate, getProfile, type ProfileInput } from "@/profile/service";
import { toGoalsDto, type GoalsDto } from "@/ui/view-models/goals";

export type MetasView = {
  today: string;
  profile: ProfileInput | null;
  /** Último peso registrado hasta hoy. */
  weightKg: number | null;
  /** Fecha (YYYY-MM-DD) de ese último peso. */
  latestWeightDate: string | null;
  /** Calculada con el perfil y el último peso. null si falta alguno. */
  suggestion: GoalBreakdown | null;
  /** Metas vigentes hoy. */
  current: GoalsDto | null;
  /**
   * El gasto medido con el registro (plan 11) y el de la fórmula, si hay datos. La sugerencia sigue siendo la de la
   * fórmula (spec, sección 7): el gasto medido se usa desde Progreso y en el asistente.
   */
  measured: { tdee: number; formulaTdee: number } | null;
};

export function getMetasView(db: Db, today: string): MetasView {
  const row = getProfile(db);
  const profile: ProfileInput | null = row
    ? { sex: row.sex, birthDate: row.birthDate, heightCm: row.heightCm, activityLevel: row.activityLevel, objective: row.objective }
    : null;
  const weight = latestWeight(db, today);
  const goals = getGoalsForDate(db, today);
  const numbers = getBodyNumbers(db, today);
  return {
    today,
    profile,
    weightKg: weight?.kg ?? null,
    latestWeightDate: weight?.date ?? null,
    suggestion: profile && weight ? calculateGoalsFor(profile, weight.kg, today) : null,
    current: goals ? toGoalsDto(goals) : null,
    measured: numbers?.measured ? { tdee: numbers.tdee, formulaTdee: numbers.formulaTdee } : null,
  };
}

/** "calculated" si los valores son exactamente los sugeridos; si se tocó alguno, "manual" (spec, sección 7). */
export function goalsSourceFor(input: GoalsDto, suggestion: GoalBreakdown | null): GoalSource {
  if (!suggestion) return "manual";
  const keys = ["kcal", "proteinG", "carbsG", "fatG", "waterMl"] as const;
  return keys.every((k) => input[k] === suggestion[k]) ? "calculated" : "manual";
}
