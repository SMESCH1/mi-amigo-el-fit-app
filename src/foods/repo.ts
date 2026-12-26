import { and, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { FOOD_SOURCES, foodAliases, foods, foodServings, type FoodSource } from "@/db/schema";

export type Food = typeof foods.$inferSelect;
export type FoodServing = typeof foodServings.$inferSelect;

/** Valores por 100 g. */
export type NewFood = {
  name: string;
  brand?: string | null;
  source: FoodSource;
  sourceRef?: string | null;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG?: number | null;
  sodiumMg?: number | null;
  kcalComputed?: boolean;
  defaultServingG?: number | null;
  verified?: boolean;
};

export type FoodPatch = Partial<
  Pick<NewFood, "name" | "brand" | "kcal" | "proteinG" | "carbsG" | "fatG" | "fiberG" | "sodiumMg" | "defaultServingG">
>;

const PATCH_KEYS = ["name", "brand", "kcal", "proteinG", "carbsG", "fatG", "fiberG", "sodiumMg", "defaultServingG"] as const;

type ValidatedFields = Pick<
  NewFood,
  "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | "fiberG" | "sodiumMg" | "defaultServingG"
>;

/** Los rangos de la app para un alimento por 100 g. También los usa el curado de la USDA (plan 10). */
export function assertValid(input: ValidatedFields): void {
  if (typeof input.name !== "string" || !input.name.trim()) throw new Error("El alimento necesita un nombre");
  const required = { kcal: input.kcal, proteinG: input.proteinG, carbsG: input.carbsG, fatG: input.fatG };
  for (const [key, value] of Object.entries(required)) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`Valor inválido en ${key}: ${value}`);
  }
  const bounds = { kcal: 900, proteinG: 100, carbsG: 100, fatG: 100 };
  for (const [key, max] of Object.entries(bounds)) {
    const value = required[key as keyof typeof required];
    if (value > max) throw new Error(`Valor fuera de rango en ${key}: ${value}`);
  }
  const macroSum = input.proteinG + input.carbsG + input.fatG;
  if (macroSum > 101) throw new Error(`Valor fuera de rango en macros: ${macroSum}`);
  const optional = { fiberG: input.fiberG, sodiumMg: input.sodiumMg };
  for (const [key, value] of Object.entries(optional)) {
    if (value != null && (!Number.isFinite(value) || value < 0)) throw new Error(`Valor inválido en ${key}: ${value}`);
  }
  const serving = input.defaultServingG;
  if (serving != null && (!Number.isFinite(serving) || serving <= 0)) {
    throw new Error(`Valor inválido en defaultServingG: ${serving}`);
  }
}

function assertSource(source: string): void {
  if (!(FOOD_SOURCES as readonly string[]).includes(source)) throw new Error(`Origen de alimento inválido: ${source}`);
}

function requireFoodExists(db: Db, foodId: number): void {
  if (!getFood(db, foodId)) throw new Error(`Alimento ${foodId} inexistente`);
}

export function createFood(db: Db, input: NewFood): Food {
  assertSource(input.source);
  assertValid(input);
  return db
    .insert(foods)
    .values({
      name: input.name.trim(),
      brand: input.brand ?? null,
      source: input.source,
      sourceRef: input.sourceRef ?? null,
      kcal: input.kcal,
      proteinG: input.proteinG,
      carbsG: input.carbsG,
      fatG: input.fatG,
      fiberG: input.fiberG ?? null,
      sodiumMg: input.sodiumMg ?? null,
      kcalComputed: input.kcalComputed ?? false,
      defaultServingG: input.defaultServingG ?? null,
      verified: input.verified ?? input.source !== "llm",
    })
    .returning()
    .get();
}

export function getFood(db: Db, id: number): Food | undefined {
  return db.select().from(foods).where(eq(foods.id, id)).get();
}

export function findBySourceRef(db: Db, source: FoodSource, sourceRef: string): Food | undefined {
  return db
    .select()
    .from(foods)
    .where(and(eq(foods.source, source), eq(foods.sourceRef, sourceRef)))
    .get();
}

/**
 * Para fuentes externas (ARGENFOODS, Open Food Facts): crea o actualiza por (source, sourceRef).
 * La fuente manda sobre lo que trae (nombre, marca, nutrientes): si un dato deja de venir, queda en null.
 * Lo que es del usuario se conserva: porción por defecto, uso, verificación, alias y porciones.
 */
export function upsertBySourceRef(db: Db, input: NewFood & { sourceRef: string }): { food: Food; created: boolean } {
  assertSource(input.source);
  const existing = findBySourceRef(db, input.source, input.sourceRef);
  if (!existing) return { food: createFood(db, input), created: true };
  assertValid(input);
  const food = db
    .update(foods)
    .set({
      name: input.name.trim(),
      brand: input.brand ?? null,
      kcal: input.kcal,
      proteinG: input.proteinG,
      carbsG: input.carbsG,
      fatG: input.fatG,
      fiberG: input.fiberG ?? null,
      sodiumMg: input.sodiumMg ?? null,
      kcalComputed: input.kcalComputed ?? false,
    })
    .where(eq(foods.id, existing.id))
    .returning()
    .get();
  return { food, created: false };
}

export function updateFood(db: Db, id: number, patch: FoodPatch): Food {
  const current = getFood(db, id);
  if (!current) throw new Error(`Alimento ${id} inexistente`);
  const values = Object.fromEntries(
    PATCH_KEYS.filter((k) => patch[k] !== undefined).map((k) => [k, patch[k]]),
  ) as FoodPatch;
  if (Object.keys(values).length === 0) return current;
  if (typeof values.name === "string") values.name = values.name.trim();
  assertValid({ ...current, ...values });
  return db.update(foods).set(values).where(eq(foods.id, id)).returning().get();
}

export function verifyFood(db: Db, id: number): Food {
  const food = db.update(foods).set({ verified: true }).where(eq(foods.id, id)).returning().get();
  if (!food) throw new Error(`Alimento ${id} inexistente`);
  return food;
}

export function markFoodUsed(db: Db, id: number, at: string): void {
  db.update(foods)
    .set({ useCount: sql`${foods.useCount} + 1`, lastUsedAt: at })
    .where(eq(foods.id, id))
    .run();
}

/** Devuelve false si el alimento ya tenía ese nombre (se compara en minúscula y sin espacios). */
export function addAlias(db: Db, foodId: number, alias: string): boolean {
  const clean = alias.trim().toLowerCase();
  if (!clean) throw new Error("El alias está vacío");
  requireFoodExists(db, foodId);
  return db.insert(foodAliases).values({ foodId, alias: clean }).onConflictDoNothing().run().changes > 0;
}

export function listAliases(db: Db, foodId: number): string[] {
  return db
    .select({ alias: foodAliases.alias })
    .from(foodAliases)
    .where(eq(foodAliases.foodId, foodId))
    .all()
    .map((r) => r.alias);
}

export function addServing(db: Db, foodId: number, label: string, grams: number): FoodServing {
  if (!label.trim()) throw new Error("La porción necesita un nombre");
  if (!Number.isFinite(grams) || grams <= 0) {
    throw new Error("Los gramos de la porción tienen que ser mayores que cero");
  }
  requireFoodExists(db, foodId);
  return db.insert(foodServings).values({ foodId, label: label.trim(), grams }).returning().get();
}

export function listServings(db: Db, foodId: number): FoodServing[] {
  return db.select().from(foodServings).where(eq(foodServings.foodId, foodId)).all();
}

/** Devuelve true si la porción existía y era de ese alimento. */
export function deleteServing(db: Db, foodId: number, servingId: number): boolean {
  return (
    db
      .delete(foodServings)
      .where(and(eq(foodServings.id, servingId), eq(foodServings.foodId, foodId)))
      .run().changes > 0
  );
}

/** Devuelve true si el otro nombre existía. Normaliza igual que addAlias. */
export function deleteAlias(db: Db, foodId: number, alias: string): boolean {
  const clean = alias.trim().toLowerCase();
  return (
    db
      .delete(foodAliases)
      .where(and(eq(foodAliases.foodId, foodId), eq(foodAliases.alias, clean)))
      .run().changes > 0
  );
}
