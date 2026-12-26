import { and, eq, inArray, or } from "drizzle-orm";
import { inTransaction, type Db } from "@/db/client";
import { foods, llmJobs, savedMeals, type Meal } from "@/db/schema";
import { addEntry, assertMeal, copyMeal, type DiaryEntry } from "@/diary/entries";
import { applySavedMeal } from "@/diary/saved-meals";
import { listServings, type Food } from "@/foods/repo";
import { sameShortcutName } from "@/foods/text";
import { addDays, assertDate } from "@/lib/dates";
import { createParseJob } from "@/llm/jobs";
import { isPortionWord, parseYesterday, readings, servingWord, type Amount } from "@/llm/shortcut-text";
import { round1 } from "@/nutrition/macros";
import { MEAL_WITH_ARTICLE } from "@/ui/labels";

/**
 * Hasta dónde un alimento propio es atajo (H18 de la revisión del plan 9). Un atajo carga en "ok", sin pasar por "sin
 * revisar", y más de 1.500 g o de 10 porciones suele ser un error de tipeo (2000 por 200). Por encima va a Claude, que
 * lo deja sin revisar.
 */
export const SHORTCUT_MAX_GRAMS = 1500;
export const SHORTCUT_MAX_COUNT = 10;

/** Un atajo del texto libre (plan 9, ADR-0013): se carga al instante, sin job y sin Claude. */
export type Shortcut =
  | { kind: "ayer"; fromDate: string; fromMeal: Meal }
  | { kind: "comida_guardada"; savedMealId: number }
  | { kind: "alimento"; foodId: number; grams: number };

/**
 * Los alimentos que valen para un atajo: los propios y las estimaciones que ya confirmó el usuario. Una estimación sin
 * confirmar no: cargarla en "ok" la verificaría sin que él la haya mirado.
 */
function shortcutFoods(db: Db): Food[] {
  return db
    .select()
    .from(foods)
    .where(or(eq(foods.source, "custom"), and(eq(foods.source, "llm"), eq(foods.verified, true))))
    .all();
}

/** Los gramos de una lectura para ese alimento, o null si no se pueden saber sin Claude. */
function gramsFor(db: Db, food: Food, amount: Amount): number | null {
  switch (amount.kind) {
    case "gramos":
      return amount.grams;
    case "porcion":
      return food.defaultServingG === null ? null : amount.count * food.defaultServingG;
    case "medida": {
      const serving = listServings(db, food.id).find((s) => sameShortcutName(servingWord(s.label), amount.unit));
      if (serving) return amount.count * serving.grams;
      return isPortionWord(amount.unit) && food.defaultServingG !== null ? amount.count * food.defaultServingG : null;
    }
  }
}

/**
 * El atajo que corresponde al texto entero, o null (plan 9):
 * - "lo mismo que ayer", con la comida o sin ella;
 * - el nombre de una comida guardada;
 * - el nombre de un alimento propio, con gramos, una medida ("2 tazas") o veces su porción habitual. Sin gramos ni
 *   porción habitual no hay atajo: los gramos los estima Claude. Tampoco con más de 1.500 g o de 10 porciones (H18).
 *
 * Los nombres se comparan salvo plural, tildes y signos, sin cambio de género (H14): "una coca" no es "Coco". Si dos
 * coinciden, no hay atajo. Una comida guardada gana sobre un alimento con el mismo nombre.
 */
export function findShortcut(db: Db, input: { text: string; date: string; meal: Meal }): Shortcut | null {
  const yesterday = parseYesterday(input.text);
  if (yesterday) return { kind: "ayer", fromDate: addDays(input.date, -1), fromMeal: yesterday === "misma" ? input.meal : yesterday };
  const options = readings(input.text);
  if (options.length === 0) return null;
  const meals = db
    .select({ id: savedMeals.id, name: savedMeals.name })
    .from(savedMeals)
    .all()
    .filter((m) => sameShortcutName(m.name, options[0].name));
  if (meals.length === 1) return { kind: "comida_guardada", savedMealId: meals[0].id };
  if (meals.length > 1) return null;
  const own = shortcutFoods(db);
  for (const reading of options) {
    const matches = own.filter((f) => sameShortcutName(f.name, reading.name));
    if (matches.length !== 1) continue;
    if (reading.amount.kind !== "gramos" && reading.amount.count > SHORTCUT_MAX_COUNT) continue;
    const grams = gramsFor(db, matches[0], reading.amount);
    if (grams !== null && grams > 0 && grams <= SHORTCUT_MAX_GRAMS) return { kind: "alimento", foodId: matches[0].id, grams: round1(grams) };
  }
  return null;
}

/**
 * Si en esa comida hay un texto que todavía no se cargó: esperando, en curso o fallado (H16). "Lo mismo que ayer"
 * copiaría solo una parte y diría que salió bien.
 */
function hasUninterpretedText(db: Db, date: string, meal: Meal): boolean {
  return (
    db
      .select({ id: llmJobs.id })
      .from(llmJobs)
      .where(
        and(
          eq(llmJobs.kind, "parse_text"),
          eq(llmJobs.date, date),
          eq(llmJobs.meal, meal),
          inArray(llmJobs.status, ["pending", "running", "failed"]),
        ),
      )
      .get() !== undefined
  );
}

/**
 * Carga el atajo en la comida. Las entradas van en "ok", como al tocar el alimento en Buscar o la comida en Guardadas;
 * "lo mismo que ayer" conserva el estado de cada una, como "Copiar de ayer" (spec 6.5).
 */
export function applyShortcut(db: Db, shortcut: Shortcut, target: { date: string; meal: Meal; now?: string }): DiaryEntry[] {
  switch (shortcut.kind) {
    case "ayer": {
      if (hasUninterpretedText(db, shortcut.fromDate, shortcut.fromMeal)) {
        throw new Error(`Ayer en ${MEAL_WITH_ARTICLE[shortcut.fromMeal]} hay un texto sin interpretar`);
      }
      const copied = copyMeal(db, { fromDate: shortcut.fromDate, toDate: target.date, meal: shortcut.fromMeal, toMeal: target.meal, now: target.now });
      if (copied.length === 0) throw new Error(`No hay nada en ${MEAL_WITH_ARTICLE[shortcut.fromMeal]} de ayer`);
      return copied;
    }
    case "comida_guardada":
      return applySavedMeal(db, { savedMealId: shortcut.savedMealId, date: target.date, meal: target.meal, now: target.now });
    case "alimento":
      return [addEntry(db, { date: target.date, meal: target.meal, foodId: shortcut.foodId, grams: shortcut.grams, now: target.now })];
  }
}

export type FreeTextOutcome = { kind: "atajo"; shortcut: Shortcut; entries: number } | { kind: "claude"; jobId: number };

/**
 * El texto libre (spec 6.1): un atajo se carga ahora mismo; si no, queda el job para Claude. Buscar y cargar van en
 * una transacción. Lo usa la pestaña Texto; la carga por Telegram (backlog 9) va a usar lo mismo.
 */
export function submitFreeText(db: Db, input: { text: string; date: string; meal: Meal; now?: Date }): FreeTextOutcome {
  assertDate(input.date);
  assertMeal(input.meal);
  const now = input.now ?? new Date();
  return inTransaction(db, () => {
    const shortcut = findShortcut(db, { text: input.text, date: input.date, meal: input.meal });
    if (!shortcut) return { kind: "claude", jobId: createParseJob(db, { text: input.text, date: input.date, meal: input.meal, now }).id };
    const entries = applyShortcut(db, shortcut, { date: input.date, meal: input.meal, now: now.toISOString() });
    return { kind: "atajo", shortcut, entries: entries.length };
  });
}
