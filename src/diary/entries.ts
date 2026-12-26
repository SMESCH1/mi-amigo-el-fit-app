import { and, asc, between, count, eq, sql } from "drizzle-orm";
import { inTransaction, type Db } from "@/db/client";
import { diaryEntries, ENTRY_STATUSES, foods, MEALS, type EntryStatus, type FoodSource, type Meal } from "@/db/schema";
import { getFood, markFoodUsed, verifyFood, type Food } from "@/foods/repo";
import { assertDate } from "@/lib/dates";
import { macrosForGrams, round1, sumMacros, type Macros } from "@/nutrition/macros";

export type DiaryEntry = typeof diaryEntries.$inferSelect;
export type DayEntry = DiaryEntry & { foodName: string; foodSource: FoodSource; foodVerified: boolean };
export type DayTotals = { byMeal: Record<Meal, Macros>; total: Macros };

export type NewEntry = {
  date: string;
  meal: Meal;
  foodId: number;
  grams: number;
  status?: EntryStatus;
  llmJobId?: number | null;
  /** Momento del uso, ISO. Por defecto, ahora. */
  now?: string;
};

export function assertMeal(meal: string): asserts meal is Meal {
  if (!(MEALS as readonly string[]).includes(meal)) throw new Error(`Comida inválida: ${meal}`);
}

function assertGrams(grams: number): void {
  if (!Number.isFinite(grams) || grams <= 0) throw new Error("Los gramos tienen que ser mayores que cero");
  if (grams > 5000) throw new Error("Una entrada no puede superar los 5000 g");
}

function requireFood(db: Db, id: number): Food {
  const food = getFood(db, id);
  if (!food) throw new Error(`Alimento ${id} inexistente`);
  return food;
}

function requireEntry(db: Db, id: number): DiaryEntry {
  const entry = getEntry(db, id);
  if (!entry) throw new Error(`Entrada ${id} inexistente`);
  return entry;
}

/** Invariante: toda entrada en ok tiene su alimento verificado. */
function ensureVerified(db: Db, food: Food): void {
  if (!food.verified) verifyFood(db, food.id);
}

export function getEntry(db: Db, id: number): DiaryEntry | undefined {
  return db.select().from(diaryEntries).where(eq(diaryEntries.id, id)).get();
}

export function addEntry(db: Db, input: NewEntry): DiaryEntry {
  assertDate(input.date);
  assertMeal(input.meal);
  assertGrams(input.grams);
  const status = input.status ?? "ok";
  if (!(ENTRY_STATUSES as readonly string[]).includes(status)) throw new Error(`Estado inválido: ${status}`);
  const food = requireFood(db, input.foodId);
  return inTransaction(db, () => {
    const entry = db
      .insert(diaryEntries)
      .values({
        date: input.date,
        meal: input.meal,
        foodId: food.id,
        grams: input.grams,
        ...macrosForGrams(food, input.grams),
        status,
        llmJobId: input.llmJobId ?? null,
      })
      .returning()
      .get();
    markFoodUsed(db, food.id, input.now ?? new Date().toISOString());
    if (status === "ok") ensureVerified(db, food);
    return entry;
  });
}

export function listDay(db: Db, date: string): DayEntry[] {
  assertDate(date);
  return db
    .select({ entry: diaryEntries, foodName: foods.name, foodSource: foods.source, foodVerified: foods.verified })
    .from(diaryEntries)
    .innerJoin(foods, eq(foods.id, diaryEntries.foodId))
    .where(eq(diaryEntries.date, date))
    .orderBy(asc(diaryEntries.id))
    .all()
    .map((r) => ({ ...r.entry, foodName: r.foodName, foodSource: r.foodSource, foodVerified: r.foodVerified }))
    .sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
}

export function updateEntryGrams(db: Db, id: number, grams: number): DiaryEntry {
  assertGrams(grams);
  const entry = requireEntry(db, id);
  const food = requireFood(db, entry.foodId);
  return inTransaction(db, () => {
    const updated = db
      .update(diaryEntries)
      .set({ grams, ...macrosForGrams(food, grams), status: "ok" })
      .where(eq(diaryEntries.id, id))
      .returning()
      .get();
    ensureVerified(db, food);
    return updated;
  });
}

export function changeEntryFood(db: Db, id: number, foodId: number,
  options: { grams?: number; now?: string } = {},
): DiaryEntry {
  const entry = requireEntry(db, id);
  const nextGrams = options.grams ?? entry.grams;
  assertGrams(nextGrams);
  const food = requireFood(db, foodId);
  return inTransaction(db, () => {
    const updated = db
      .update(diaryEntries)
      .set({ foodId: food.id, grams: nextGrams, ...macrosForGrams(food, nextGrams), status: "ok" })
      .where(eq(diaryEntries.id, id))
      .returning()
      .get();
    if (food.id !== entry.foodId) markFoodUsed(db, food.id, options.now ?? new Date().toISOString());
    ensureVerified(db, food);
    return updated;
  });
}

export function confirmEntry(db: Db, id: number): DiaryEntry {
  const entry = requireEntry(db, id);
  const food = requireFood(db, entry.foodId);
  return inTransaction(db, () => {
    const updated = db.update(diaryEntries).set({ status: "ok" }).where(eq(diaryEntries.id, id)).returning().get();
    ensureVerified(db, food);
    return updated;
  });
}

export function deleteEntry(db: Db, id: number): void {
  db.delete(diaryEntries).where(eq(diaryEntries.id, id)).run();
}

export function dayTotals(db: Db, date: string): DayTotals {
  assertDate(date);
  const entries = db.select().from(diaryEntries).where(eq(diaryEntries.date, date)).all();
  const byMeal = Object.fromEntries(
    MEALS.map((meal) => [meal, sumMacros(entries.filter((e) => e.meal === meal))]),
  ) as Record<Meal, Macros>;
  return { byMeal, total: sumMacros(entries) };
}

export type DailyTotal = { date: string; kcal: number; proteinG: number };

/** kcal y proteína de cada día con entradas entre fromDate y toDate (incluidos), en orden de fecha. */
export function dailyTotals(db: Db, fromDate: string, toDate: string): DailyTotal[] {
  assertDate(fromDate);
  assertDate(toDate);
  return db
    .select({
      date: diaryEntries.date,
      kcal: sql<number>`sum(${diaryEntries.kcal})`,
      proteinG: sql<number>`sum(${diaryEntries.proteinG})`,
    })
    .from(diaryEntries)
    .where(between(diaryEntries.date, fromDate, toDate))
    .groupBy(diaryEntries.date)
    .orderBy(asc(diaryEntries.date))
    .all()
    .map((r) => ({ date: r.date, kcal: round1(r.kcal), proteinG: round1(r.proteinG) }));
}

/**
 * "Copiar de ayer": copia una comida de otro día, recalculando con los valores actuales de cada alimento. Con `toMeal`,
 * a otra comida: "lo mismo que ayer en la cena", escrito en el almuerzo (plan 9).
 */
export function copyMeal(db: Db, input: { fromDate: string; toDate: string; meal: Meal; toMeal?: Meal; now?: string }): DiaryEntry[] {
  assertDate(input.fromDate);
  assertDate(input.toDate);
  assertMeal(input.meal);
  const toMeal = input.toMeal ?? input.meal;
  assertMeal(toMeal);
  if (input.fromDate === input.toDate) throw new Error("No se puede copiar una comida sobre el mismo día");
  return inTransaction(db, () => {
    const source = db
      .select()
      .from(diaryEntries)
      .where(and(eq(diaryEntries.date, input.fromDate), eq(diaryEntries.meal, input.meal)))
      .orderBy(asc(diaryEntries.id))
      .all();
    return source.map((e) =>
      addEntry(db, { date: input.toDate, meal: toMeal, foodId: e.foodId, grams: e.grams, status: e.status, now: input.now }),
    );
  });
}

/** Entradas "sin revisar" entre fromDate y toDate, incluidas (resumen semanal, plan 6). */
export function countUnreviewed(db: Db, fromDate: string, toDate: string): number {
  assertDate(fromDate);
  assertDate(toDate);
  return (
    db
      .select({ n: count() })
      .from(diaryEntries)
      .where(and(between(diaryEntries.date, fromDate, toDate), eq(diaryEntries.status, "sin_revisar")))
      .get()?.n ?? 0
  );
}
