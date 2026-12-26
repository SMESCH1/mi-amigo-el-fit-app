import { and, count, countDistinct, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { diaryEntries, foods, savedMealItems } from "@/db/schema";
import { getFood, type Food } from "@/foods/repo";
import { compareByName } from "@/lib/sort";

/** Los que se pueden editar y borrar desde la app. Los de ARGENFOODS los pisa la próxima importación. */
const OWN_SOURCES = ["custom", "llm"] as const;

export type FoodUsage = { entries: number; savedMeals: number };

export function isOwnFood(food: Pick<Food, "source">): boolean {
  return (OWN_SOURCES as readonly string[]).includes(food.source);
}

/** Por nombre, en orden alfabético castellano. */
export function listOwnFoods(db: Db): Food[] {
  return db.select().from(foods).where(inArray(foods.source, [...OWN_SOURCES])).all().sort(compareByName);
}

/** Cuántos hay, sin traer las filas. */
export function countOwnFoods(db: Db): number {
  return db.select({ n: count() }).from(foods).where(inArray(foods.source, [...OWN_SOURCES])).get()?.n ?? 0;
}

export function requireOwnFood(db: Db, id: number): Food {
  const food = getFood(db, id);
  if (!food) throw new Error(`Alimento ${id} inexistente`);
  if (!isOwnFood(food)) throw new Error("Solo se pueden cambiar los alimentos propios");
  return food;
}

export function foodUsage(db: Db, id: number): FoodUsage {
  const entries = db.select({ n: count() }).from(diaryEntries).where(eq(diaryEntries.foodId, id)).get()?.n ?? 0;
  const savedMeals =
    db
      .select({ n: countDistinct(savedMealItems.savedMealId) })
      .from(savedMealItems)
      .where(eq(savedMealItems.foodId, id))
      .get()?.n ?? 0;
  return { entries, savedMeals };
}

/** "2 entradas del diario y 1 comida guardada", o null si no se usa. */
export function describeUsage(usage: FoodUsage): string | null {
  const parts: string[] = [];
  if (usage.entries > 0) parts.push(`${usage.entries} ${usage.entries === 1 ? "entrada" : "entradas"} del diario`);
  if (usage.savedMeals > 0) {
    parts.push(`${usage.savedMeals} ${usage.savedMeals === 1 ? "comida guardada" : "comidas guardadas"}`);
  }
  return parts.length > 0 ? parts.join(" y ") : null;
}

/**
 * Borra un alimento propio que no se usa. Con uso, tira un error que dice dónde está: las entradas
 * y las comidas guardadas apuntan al alimento y la clave foránea no deja borrarlo.
 * Las porciones y los otros nombres se van en cascada; los triggers sacan el alimento de la búsqueda.
 */
export function deleteOwnFood(db: Db, id: number): void {
  requireOwnFood(db, id);
  const usage = describeUsage(foodUsage(db, id));
  if (usage) throw new Error(`No se puede borrar: está en ${usage}.`);
  db.delete(foods).where(and(eq(foods.id, id), inArray(foods.source, [...OWN_SOURCES]))).run();
}
