import type { Goals } from "@/profile/service";

/** Metas de un día, sin id, vigencia ni origen. */
export type GoalsDto = { kcal: number; proteinG: number; carbsG: number; fatG: number; waterMl: number };

export function toGoalsDto(goals: Goals): GoalsDto {
  return { kcal: goals.kcal, proteinG: goals.proteinG, carbsG: goals.carbsG, fatG: goals.fatG, waterMl: goals.waterMl };
}
