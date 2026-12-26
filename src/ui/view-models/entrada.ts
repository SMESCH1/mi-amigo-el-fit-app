import "server-only";
import type { Db } from "@/db/client";
import type { EntryStatus, Meal } from "@/db/schema";
import { getEntry } from "@/diary/entries";
import { getFood, listServings, type Food } from "@/foods/repo";
import { learnedAliasFor } from "@/llm/corrections";
import { entryReading } from "@/llm/parse-result";
import type { Macros } from "@/nutrition/macros";
import { SOURCE_DETAILS } from "@/ui/labels";
import { servingOptions, type ServingDto } from "@/ui/view-models/agregar";

export type EntradaView = {
  id: number;
  date: string;
  meal: Meal;
  foodName: string;
  grams: number;
  status: EntryStatus;
  per100g: Macros;
  servings: ServingDto[];
  /** De dónde sale el número (plan 9): "ARGENFOODS, la tabla de la UNLu", "Estimado por Claude, sin confirmar"… */
  source: string;
  /** El pedazo del texto libre del que salió la entrada, si salió de uno (plan 9). */
  fromText: string | null;
};

/** El texto de "De dónde sale": la fuente del alimento y, si lo estimó Claude, si el usuario ya lo confirmó. */
export function entrySource(food: Pick<Food, "source" | "verified">): string {
  const base = SOURCE_DETAILS[food.source];
  if (food.source !== "llm") return base;
  return `${base}, ${food.verified ? "confirmado por vos" : "sin confirmar"}`;
}

export function getEntradaView(db: Db, id: number): EntradaView | null {
  const entry = getEntry(db, id);
  if (!entry) return null;
  const food = getFood(db, entry.foodId);
  if (!food) return null;
  const servings = listServings(db, food.id).map((s) => ({ label: s.label, grams: s.grams }));
  return {
    id: entry.id,
    date: entry.date,
    meal: entry.meal,
    foodName: food.name,
    grams: entry.grams,
    status: entry.status,
    per100g: { kcal: food.kcal, proteinG: food.proteinG, carbsG: food.carbsG, fatG: food.fatG },
    servings: servingOptions(food.defaultServingG, servings),
    source: entrySource(food),
    fromText: entryReading(db, entry)?.texto ?? null,
  };
}

/**
 * "Aprendí «…» para …" con "Deshacer" (plan 9, H13). Lo muestra el detalle justo después de "Cambiar alimento", con
 * `?aprendido=1`. `active` es false cuando ya se deshizo.
 */
export type LearnedNotice = { foodId: number; foodName: string; alias: string; active: boolean };

export function getLearnedNotice(db: Db, entryId: number): LearnedNotice | null {
  const learned = learnedAliasFor(db, entryId);
  const food = learned ? getFood(db, learned.foodId) : undefined;
  if (!learned || !food) return null;
  return { foodId: learned.foodId, foodName: food.name, alias: learned.alias, active: learned.active };
}

/** La entrada cuyo alimento se va a reemplazar: de dónde vuelve la hoja y qué gramos propone. */
export type ReplaceTarget = { id: number; date: string; meal: Meal; grams: number; foodName: string };

export function getReplaceTarget(db: Db, id: number): ReplaceTarget | null {
  const entry = getEntry(db, id);
  if (!entry) return null;
  const food = getFood(db, entry.foodId);
  if (!food) return null;
  return { id: entry.id, date: entry.date, meal: entry.meal, grams: entry.grams, foodName: food.name };
}
