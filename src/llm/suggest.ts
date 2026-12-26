import { and, desc, eq, inArray, lt, ne, or } from "drizzle-orm";
import { z } from "zod";
import { inTransaction, type Db } from "@/db/client";
import { llmJobs } from "@/db/schema";
import { addEntry, dayTotals, type DiaryEntry } from "@/diary/entries";
import { listSavedMeals } from "@/diary/saved-meals";
import { getFood, type Food } from "@/foods/repo";
import { frequentFoods, recentFoods } from "@/foods/search";
import { assertDate, suggestMeal, todayAR } from "@/lib/dates";
import { completeJob, deleteOwnedJob, ORPHANED_RUNNING_MS, type LlmJob } from "@/llm/jobs";
import { buildSuggestMessage, SUGGEST_SYSTEM, type SuggestCandidate, type SuggestSavedMeal } from "@/llm/prompts";
import type { LlmProvider } from "@/llm/provider";
import { suggestJsonSchema, suggestSchema, type Suggestion } from "@/llm/schemas";
import { callValidated } from "@/llm/validated";
import { macrosForGrams, sumMacros, type Macros } from "@/nutrition/macros";
import { getGoalsForDate } from "@/profile/service";

const FREQUENT = 15;
const RECENT = 15;
const MAX_SAVED_MEALS = 10;
const MAX_CANDIDATES = 40;

const macros = z.object({ kcal: z.number(), proteinG: z.number(), carbsG: z.number(), fatG: z.number() });

/** Lo que guarda el worker en result_json (plan 6). Los totales los calcula el código con la base, nunca Claude. */
export const suggestionResultSchema = z.object({
  /** Lo que faltaba del día cuando se armaron las opciones. */
  remaining: macros,
  options: z
    .array(
      z.object({
        title: z.string(),
        items: z.array(z.object({ foodId: z.number().int().positive(), name: z.string(), grams: z.number().positive() })).min(1),
        totals: macros,
      }),
    )
    .max(3),
  /**
   * Sin opciones y sin llamar a Claude: sin alimentos usados no hay con qué armarlas (sin_candidatos), y con la meta
   * cumplida (se cargó una comida mientras la sugerencia esperaba) no hay nada que sugerir (meta_cumplida).
   */
  reason: z.enum(["sin_candidatos", "meta_cumplida"]).optional(),
});
export type SuggestionResult = z.infer<typeof suggestionResultSchema>;

/** El result_json de una sugerencia, o null si falta o no valida. */
export function parseSuggestionResult(json: string | null): SuggestionResult | null {
  if (!json) return null;
  try {
    const parsed = suggestionResultSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Lo que falta del día contra la meta, sin negativos, redondeado como "Te quedan". null si ese día no tiene metas. */
export function remainingFor(db: Db, date: string): Macros | null {
  const goals = getGoalsForDate(db, date);
  if (!goals) return null;
  const eaten = dayTotals(db, date).total;
  const left = (goal: number, value: number) => Math.max(0, Math.round(goal) - Math.round(value));
  return {
    kcal: left(goals.kcal, eaten.kcal),
    proteinG: left(goals.proteinG, eaten.proteinG),
    carbsG: left(goals.carbsG, eaten.carbsG),
    fatG: left(goals.fatG, eaten.fatG),
  };
}

/** La sugerencia de ese día, si hay. A lo sumo una: createSuggestJob no deja crear otra. */
export function getSuggestJob(db: Db, date: string): LlmJob | undefined {
  assertDate(date);
  return db
    .select()
    .from(llmJobs)
    .where(and(eq(llmJobs.kind, "suggest"), eq(llmJobs.date, date)))
    .orderBy(desc(llmJobs.id))
    .limit(1)
    .get();
}

/** "¿Qué como?": solo hoy, con metas, con kcal por delante y una por día. La comida sale de la hora (suggestMeal). */
export function createSuggestJob(db: Db, input: { date: string; now?: Date }): LlmJob {
  const now = input.now ?? new Date();
  assertDate(input.date);
  if (input.date !== todayAR(now)) throw new Error("Las sugerencias son solo para hoy");
  return inTransaction(db, () => {
    const remaining = remainingFor(db, input.date);
    if (!remaining) throw new Error("Definí tus metas para pedir sugerencias");
    if (remaining.kcal <= 0) throw new Error("Ya llegaste a la meta de hoy");
    if (getSuggestJob(db, input.date)) throw new Error("Ya pediste opciones para hoy: descartalas para pedir otras");
    const at = now.toISOString();
    return db
      .insert(llmJobs)
      .values({ kind: "suggest", inputText: "", date: input.date, meal: suggestMeal(now), createdAt: at, updatedAt: at, nextAttemptAt: at })
      .returning()
      .get();
  });
}

/**
 * Candidatos: los más frecuentes, los más recientes y los de las comidas guardadas, sin repetir, solo verificados y
 * hasta 40. Una estimación sin revisar no entra: cargarla en "ok" la verificaría sin que el usuario la mire.
 */
export function suggestionCandidates(db: Db): { foods: Food[]; savedMeals: SuggestSavedMeal[] } {
  const byId = new Map<number, Food>();
  const add = (food: Food | undefined) => {
    if (food && food.verified && !byId.has(food.id) && byId.size < MAX_CANDIDATES) byId.set(food.id, food);
  };
  for (const food of frequentFoods(db, FREQUENT)) add(food);
  for (const food of recentFoods(db, RECENT)) add(food);
  const saved = listSavedMeals(db).slice(0, MAX_SAVED_MEALS);
  for (const meal of saved) for (const item of meal.items) add(getFood(db, item.foodId));
  const savedMeals = saved
    .filter((meal) => meal.items.every((item) => byId.has(item.foodId)))
    .map((meal) => ({ name: meal.name, items: meal.items.map((item) => ({ id: item.foodId, name: item.foodName, grams: item.grams })) }));
  return { foods: [...byId.values()], savedMeals };
}

const toCandidate = (f: Food): SuggestCandidate => ({
  id: f.id,
  name: f.name,
  kcal: f.kcal,
  proteinG: f.proteinG,
  carbsG: f.carbsG,
  fatG: f.fatG,
  servingG: f.defaultServingG,
});

/** calledClaude: si hubo una llamada que terminó. El worker solo sale de failing con una (Healthchecks). */
export type SuggestOutcome = { expired: boolean; options: number; calledClaude: boolean };

/**
 * Una llamada (plan 6): Claude elige entre los candidatos y el código calcula los totales con la base. Una sugerencia
 * de un día que ya pasó se borra sin llamar a Claude. Completar el job va en una transacción, con el lease.
 */
export async function processSuggestJob(db: Db, job: LlmJob, provider: LlmProvider, now: Date = new Date()): Promise<SuggestOutcome> {
  if (job.date !== todayAR(now)) {
    deleteOwnedJob(db, job);
    return { expired: true, options: 0, calledClaude: false };
  }
  const remaining = remainingFor(db, job.date);
  // No pasa: las metas no se borran y createSuggestJob las pidió. Si pasa, es un bug y el worker lo trata como tal.
  if (!remaining) throw new Error("El día de la sugerencia no tiene metas");
  const finish = (result: SuggestionResult) => inTransaction(db, () => completeJob(db, job, result, now));
  // createSuggestJob ya lo controló, pero la sugerencia pudo esperar un reintento mientras se cargaba la cena.
  if (remaining.kcal <= 0) {
    finish({ remaining, options: [], reason: "meta_cumplida" });
    return { expired: false, options: 0, calledClaude: false };
  }

  const { foods, savedMeals } = suggestionCandidates(db);
  if (foods.length === 0) {
    finish({ remaining, options: [], reason: "sin_candidatos" });
    return { expired: false, options: 0, calledClaude: false };
  }

  const byId = new Map(foods.map((food) => [food.id, food]));
  const check = (suggestion: Suggestion): string | null => {
    for (const [index, option] of suggestion.opciones.entries()) {
      const ids = option.items.map((item) => item.food_id);
      const unknown = ids.find((id) => !byId.has(id));
      if (unknown !== undefined) return `el id ${unknown} de la opción ${index + 1} no está en la lista`;
      if (new Set(ids).size !== ids.length) return `la opción ${index + 1} repite un alimento`;
    }
    return null;
  };
  const message = buildSuggestMessage({ meal: job.meal, remaining, candidates: foods.map(toCandidate), savedMeals });
  const suggestion = await callValidated(provider, SUGGEST_SYSTEM, message, suggestJsonSchema, suggestSchema, check);

  const options = suggestion.opciones.map((option) => {
    const items = option.items.map((item) => {
      const food = byId.get(item.food_id) as Food; // check ya garantizó que es candidato
      return { food, grams: Math.round(item.gramos) };
    });
    return {
      title: option.titulo,
      items: items.map(({ food, grams }) => ({ foodId: food.id, name: food.name, grams })),
      totals: sumMacros(items.map(({ food, grams }) => macrosForGrams(food, grams))),
    };
  });
  finish({ remaining, options });
  return { expired: false, options: options.length, calledClaude: true };
}

/** Margen para comparar las kcal mostradas con las de ahora: los totales se guardan redondeados a un decimal. */
const KCAL_TOLERANCE = 1;

/**
 * "Cargar": entradas en "ok" (las eligió el usuario) en la comida y el día de la sugerencia, y la sugerencia se borra.
 * Todo en una transacción: si un alimento ya no existe, no se carga nada. Si un alimento cambió desde que se armó la
 * opción (las kcal de ahora difieren en más de 1 de las que mostró la tarjeta), tampoco: se cargaría otra cosa.
 */
export function applySuggestion(db: Db, input: { jobId: number; option: number; now?: string }): DiaryEntry[] {
  return inTransaction(db, () => {
    const job = db
      .select()
      .from(llmJobs)
      .where(and(eq(llmJobs.id, input.jobId), eq(llmJobs.kind, "suggest"), eq(llmJobs.status, "done")))
      .get();
    const result = parseSuggestionResult(job?.resultJson ?? null);
    if (!job || !result) throw new Error("Esas opciones ya no están");
    const option = result.options[input.option];
    if (!option) throw new Error("Esa opción no existe");
    const current = option.items.map((item) => ({ food: getFood(db, item.foodId), grams: item.grams }));
    if (current.some(({ food }) => !food)) {
      throw new Error("Un alimento de esa opción ya no existe: descartá las opciones y pedí otras");
    }
    const totals = sumMacros(current.map(({ food, grams }) => macrosForGrams(food as Food, grams)));
    if (Math.abs(totals.kcal - option.totals.kcal) > KCAL_TOLERANCE) {
      throw new Error("Cambió un alimento de esa opción: descartá las opciones y pedí otras");
    }
    const entries = option.items.map((item) =>
      addEntry(db, { date: job.date, meal: job.meal, foodId: item.foodId, grams: item.grams, status: "ok", now: input.now }),
    );
    db.delete(llmJobs).where(eq(llmJobs.id, job.id)).run();
    return entries;
  });
}

/** discarded: se borró. running: el worker la está procesando y no se toca. missing: ya no está (o no es una sugerencia). */
export type DiscardSuggestionResult = "discarded" | "running" | "missing";

/** "Descartar": la sugerencia lista, fallada o en espera. Nunca una que el worker está procesando, salvo huérfana. */
export function discardSuggestion(db: Db, id: number, now: Date = new Date()): DiscardSuggestionResult {
  const isSuggestion = and(eq(llmJobs.id, id), eq(llmJobs.kind, "suggest"));
  const orphaned = and(eq(llmJobs.status, "running"), lt(llmJobs.updatedAt, new Date(now.getTime() - ORPHANED_RUNNING_MS).toISOString()));
  const deleted = db
    .delete(llmJobs)
    .where(and(isSuggestion, or(inArray(llmJobs.status, ["pending", "done", "failed"]), orphaned)))
    .run().changes;
  if (deleted > 0) return "discarded";
  // Lo único que el delete deja en pie es una que corre de verdad.
  return db.select({ id: llmJobs.id }).from(llmJobs).where(isSuggestion).get() ? "running" : "missing";
}

/** Limpieza diaria del worker: las sugerencias de días anteriores ya no sirven. Una que corre la borra el worker al terminar. */
export function deleteStaleSuggestJobs(db: Db, today: string): number {
  assertDate(today);
  return db
    .delete(llmJobs)
    .where(and(eq(llmJobs.kind, "suggest"), lt(llmJobs.date, today), ne(llmJobs.status, "running")))
    .run().changes;
}
