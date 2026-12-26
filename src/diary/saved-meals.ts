import { asc, eq } from "drizzle-orm";
import { inTransaction, type Db } from "@/db/client";
import { foods, savedMealItems, savedMeals, type Meal } from "@/db/schema";
import { assertDate } from "@/lib/dates";
import { compareByName } from "@/lib/sort";
import { addEntry, assertMeal, listDay, type DiaryEntry } from "@/diary/entries";

export type SavedMealItem = { foodId: number; grams: number; foodName: string };
export type SavedMealWithItems = { id: number; name: string; items: SavedMealItem[] };

export function getSavedMeal(db: Db, id: number): SavedMealWithItems | undefined {
  const meal = db.select().from(savedMeals).where(eq(savedMeals.id, id)).get();
  if (!meal) return undefined;
  const items = db
    .select({ foodId: savedMealItems.foodId, grams: savedMealItems.grams, foodName: foods.name })
    .from(savedMealItems)
    .innerJoin(foods, eq(foods.id, savedMealItems.foodId))
    .where(eq(savedMealItems.savedMealId, id))
    .orderBy(asc(savedMealItems.id))
    .all();
  return { id: meal.id, name: meal.name, items };
}

function requireSavedMeal(db: Db, id: number): SavedMealWithItems {
  const meal = getSavedMeal(db, id);
  if (!meal) throw new Error(`Comida guardada ${id} inexistente`);
  return meal;
}

export function saveMealFromDay(db: Db, input: { name: string; date: string; meal: Meal }): SavedMealWithItems {
  assertDate(input.date);
  assertMeal(input.meal);
  const name = input.name.trim();
  if (!name) throw new Error("La comida guardada necesita un nombre");
  const entries = listDay(db, input.date).filter((e) => e.meal === input.meal);
  if (entries.length === 0) throw new Error("No hay nada cargado en esa comida");
  if (entries.some((e) => e.status === "sin_revisar")) {
    throw new Error("Revisá las entradas sin revisar antes de guardar la comida");
  }
  const savedId = inTransaction(db, () => {
    const saved = db.insert(savedMeals).values({ name }).returning().get();
    db.insert(savedMealItems)
      .values(entries.map((e) => ({ savedMealId: saved.id, foodId: e.foodId, grams: e.grams })))
      .run();
    return saved.id;
  });
  return requireSavedMeal(db, savedId);
}

/** Por nombre, en orden alfabético castellano. */
export function listSavedMeals(db: Db): SavedMealWithItems[] {
  return db
    .select({ id: savedMeals.id, name: savedMeals.name })
    .from(savedMeals)
    .all()
    .sort(compareByName)
    .map((m) => requireSavedMeal(db, m.id));
}

export function applySavedMeal(
  db: Db,
  input: { savedMealId: number; date: string; meal: Meal; now?: string },
): DiaryEntry[] {
  assertDate(input.date);
  assertMeal(input.meal);
  const saved = requireSavedMeal(db, input.savedMealId);
  return inTransaction(db, () =>
    saved.items.map((item) =>
      addEntry(db, { date: input.date, meal: input.meal, foodId: item.foodId, grams: item.grams, now: input.now }),
    ),
  );
}

export function deleteSavedMeal(db: Db, id: number): void {
  db.delete(savedMeals).where(eq(savedMeals.id, id)).run();
}

export function renameSavedMeal(db: Db, id: number, name: string): SavedMealWithItems {
  const clean = name.trim();
  if (!clean) throw new Error("La comida guardada necesita un nombre");
  requireSavedMeal(db, id);
  db.update(savedMeals).set({ name: clean }).where(eq(savedMeals.id, id)).run();
  return requireSavedMeal(db, id);
}
