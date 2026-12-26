import "server-only";
import type { Db } from "@/db/client";
import type { FoodSource } from "@/db/schema";
import { listSavedMeals } from "@/diary/saved-meals";
import { getFood, listServings, type Food } from "@/foods/repo";
import { frequentFoods, recentFoods, searchFoodMatches } from "@/foods/search";
import type { Macros } from "@/nutrition/macros";

/** Un alimento en la lista de búsqueda. Valores por 100 g. */
export type FoodHit = {
  id: number;
  name: string;
  brand: string | null;
  kcal: number;
  source: FoodSource;
  verified: boolean;
};

export type FoodSuggestions = { recent: FoodHit[]; frequent: FoodHit[] };

/**
 * Lo que devuelve GET /api/alimentos. `partial`: ninguno tiene todas las palabras (plan 10). `corrected`: salen de
 * corregir un error de tipeo, no de lo que se escribió (H21).
 */
export type FoodSearchResult = { items: FoodHit[]; partial: boolean; corrected: boolean };
export type ServingDto = { label: string; grams: number };

export type FoodForAdd = {
  id: number;
  name: string;
  brand: string | null;
  per100g: Macros;
  defaultGrams: number;
  servings: ServingDto[];
};

export type SavedMealOption = { id: number; name: string; items: { name: string; grams: number }[] };

export function toFoodHit(f: Food): FoodHit {
  return {
    id: f.id,
    name: f.name,
    brand: f.brand,
    kcal: f.kcal,
    source: f.source,
    verified: f.verified,
  };
}

export function searchFoodHits(db: Db, query: string, limit = 20): FoodSearchResult {
  const { foods, partial, corrected } = searchFoodMatches(db, query, limit);
  return { items: foods.map(toFoodHit), partial, corrected };
}

/** Antes de escribir: los recientes y, aparte, los frecuentes que no están entre los recientes. */
export function suggestFoods(db: Db, limit = 8): FoodSuggestions {
  const recent = recentFoods(db, limit).map(toFoodHit);
  const seen = new Set(recent.map((f) => f.id));
  const frequent = frequentFoods(db, limit * 2)
    .filter((f) => !seen.has(f.id))
    .slice(0, limit)
    .map(toFoodHit);
  return { recent, frequent };
}

/** Porciones del alimento, con la porción por defecto primero si no coincide con ninguna. */
export function servingOptions(defaultServingG: number | null, servings: ServingDto[]): ServingDto[] {
  const hasDefault = defaultServingG == null || servings.some((s) => s.grams === defaultServingG);
  return hasDefault ? servings : [{ label: "Porción", grams: defaultServingG }, ...servings];
}

export function getFoodForAdd(db: Db, foodId: number): FoodForAdd | null {
  const food = getFood(db, foodId);
  if (!food) return null;
  const servings = listServings(db, food.id).map((s) => ({ label: s.label, grams: s.grams }));
  return {
    id: food.id,
    name: food.name,
    brand: food.brand,
    per100g: { kcal: food.kcal, proteinG: food.proteinG, carbsG: food.carbsG, fatG: food.fatG },
    defaultGrams: food.defaultServingG ?? 100,
    servings: servingOptions(food.defaultServingG, servings),
  };
}

export function listSavedMealOptions(db: Db): SavedMealOption[] {
  return listSavedMeals(db).map((m) => ({
    id: m.id,
    name: m.name,
    items: m.items.map((i) => ({ name: i.foodName, grams: i.grams })),
  }));
}
