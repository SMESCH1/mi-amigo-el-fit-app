import { desc, eq, lte } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  ACTIVITY_LEVELS,
  GOAL_SOURCES,
  OBJECTIVES,
  SEXES,
  goals,
  profile,
  type ActivityLevel,
  type GoalSource,
  type Objective,
  type Sex,
} from "@/db/schema";
import { latestWeight, listWeights } from "@/body/service";
import { dailyTotals } from "@/diary/entries";
import { assertDate, isIsoDate, todayAR } from "@/lib/dates";
import { estimateTdee, tdeeWindow, type TdeeEstimate } from "@/nutrition/adaptive-tdee";
import { bodyNumbers, type BodyNumbers } from "@/nutrition/body";
import { ageOn, calculateGoals, GOAL_BOUNDS, type GoalBreakdown } from "@/nutrition/goals";

export type Profile = typeof profile.$inferSelect;
export type ProfileInput = {
  sex: Sex;
  birthDate: string;
  heightCm: number;
  activityLevel: ActivityLevel;
  objective: Objective;
};

export type Goals = typeof goals.$inferSelect;
export type GoalsInput = {
  effectiveFrom: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl: number;
  source: GoalSource;
};

const PROFILE_ID = 1;

export function getProfile(db: Db): Profile | undefined {
  return db.select().from(profile).where(eq(profile.id, PROFILE_ID)).get();
}

export function saveProfile(db: Db, input: ProfileInput, today: string = todayAR()): Profile {
  const { sex, birthDate, heightCm, activityLevel, objective } = input;
  if (!(SEXES as readonly string[]).includes(sex)) throw new Error(`Sexo inválido: ${sex}`);
  if (!(ACTIVITY_LEVELS as readonly string[]).includes(activityLevel)) {
    throw new Error(`Nivel de actividad inválido: ${activityLevel}`);
  }
  if (!(OBJECTIVES as readonly string[]).includes(objective)) throw new Error(`Objetivo inválido: ${objective}`);
  if (typeof heightCm !== "number" || !Number.isFinite(heightCm) || heightCm < 100 || heightCm > 250) {
    throw new Error("La altura tiene que estar entre 100 y 250 cm");
  }
  if (!isIsoDate(birthDate)) throw new Error(`Fecha de nacimiento inválida: ${birthDate}`);
  assertDate(today);
  const age = ageOn(birthDate, today);
  if (age < 10 || age > 120) throw new Error("La edad tiene que estar entre 10 y 120 años");
  const values = { sex, birthDate, heightCm, activityLevel, objective, updatedAt: new Date().toISOString() };
  return db
    .insert(profile)
    .values({ id: PROFILE_ID, ...values })
    .onConflictDoUpdate({ target: profile.id, set: values })
    .returning()
    .get();
}

/** Metas sugeridas para el perfil, con el peso dado y la edad a `onDate`. */
export function calculateGoalsFor(p: ProfileInput, weightKg: number, onDate: string): GoalBreakdown {
  assertDate(onDate);
  if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 400) {
    throw new Error("El peso tiene que estar entre 20 y 400 kg");
  }
  return calculateGoals({
    sex: p.sex,
    ageYears: ageOn(p.birthDate, onDate),
    heightCm: p.heightCm,
    weightKg,
    activity: p.activityLevel,
    objective: p.objective,
  });
}

/**
 * El gasto medido (plan 11): los pesajes desde 8 semanas antes de la ventana hasta hoy, y las kcal de cada día de la
 * ventana. `bmr` es el basal de la fórmula: un gasto menor no se usa.
 */
export function getAdaptiveTdee(db: Db, today: string, bmr: number): TdeeEstimate {
  const { windowStart, windowEnd, lookbackStart } = tdeeWindow(today);
  return estimateTdee({
    today,
    weighIns: listWeights(db, lookbackStart, today).map((w) => ({ date: w.date, kg: w.kg })),
    days: dailyTotals(db, windowStart, windowEnd).map((d) => ({ date: d.date, kcal: d.kcal })),
    bmr,
  });
}

/**
 * Los números del asistente de metas (plan 8), con el perfil y el último peso hasta `today`, y el gasto medido (plan 11).
 * Si el gasto medido está ("ok"), reemplaza al de la fórmula en `numbers`. null si falta el perfil o el peso.
 */
export function getBodyNumbersWithEstimate(db: Db, today: string): { numbers: BodyNumbers; estimate: TdeeEstimate } | null {
  assertDate(today);
  const row = getProfile(db);
  const weight = latestWeight(db, today);
  if (!row || !weight) return null;
  const input = {
    sex: row.sex,
    birthDate: row.birthDate,
    heightCm: row.heightCm,
    activityLevel: row.activityLevel,
    objective: row.objective,
    weightKg: weight.kg,
    today,
  };
  const formula = bodyNumbers(input);
  const estimate = getAdaptiveTdee(db, today, formula.bmr);
  if (estimate.status !== "ok") return { numbers: formula, estimate };
  const { tdee, windowDays, confidence } = estimate;
  return { numbers: bodyNumbers({ ...input, measured: { tdee, windowDays, confidence } }), estimate };
}

/** Los números del asistente de metas (plan 8), con el gasto medido si hay (plan 11). null si falta el perfil o el peso. */
export function getBodyNumbers(db: Db, today: string): BodyNumbers | null {
  return getBodyNumbersWithEstimate(db, today)?.numbers ?? null;
}

/** La meta vigente en `date`: la de `effective_from` más reciente que no sea posterior. */
export function getGoalsForDate(db: Db, date: string): Goals | undefined {
  assertDate(date);
  return db
    .select()
    .from(goals)
    .where(lte(goals.effectiveFrom, date))
    .orderBy(desc(goals.effectiveFrom))
    .limit(1)
    .get();
}

export function saveGoals(db: Db, input: GoalsInput): Goals {
  const { effectiveFrom, source } = input;
  assertDate(effectiveFrom);
  if (!(GOAL_SOURCES as readonly string[]).includes(source)) throw new Error(`Origen de metas inválido: ${source}`);
  const values = {
    kcal: input.kcal,
    proteinG: input.proteinG,
    carbsG: input.carbsG,
    fatG: input.fatG,
    waterMl: input.waterMl,
  };
  for (const [key, value] of Object.entries(values)) {
    const [min, max] = GOAL_BOUNDS[key as keyof typeof GOAL_BOUNDS];
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Valor inválido en ${key}: ${value}`);
  }
  return db
    .insert(goals)
    .values({ effectiveFrom, ...values, source })
    .onConflictDoUpdate({ target: goals.effectiveFrom, set: { ...values, source } })
    .returning()
    .get();
}
