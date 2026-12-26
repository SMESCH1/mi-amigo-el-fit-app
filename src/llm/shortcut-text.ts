import type { Meal } from "@/db/schema";
import { foldText, sameWord } from "@/foods/text";

/**
 * El texto de un atajo (plan 9): minúsculas, sin tildes ni signos y con los espacios juntos. Una coma o un punto entre
 * dígitos queda: es un decimal ("1,5 tazas").
 */
export function normalizeShortcutText(text: string): string {
  return foldText(text)
    .replace(/[^\p{L}\p{N}.,]+/gu, " ")
    .replace(/[.,](?!\d)|(?<!\d)[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const MEAL_WORDS: Record<string, Meal> = {
  desayuno: "desayuno",
  almuerzo: "almuerzo",
  merienda: "merienda",
  cena: "cena",
  colacion: "colacion",
  mediodia: "almuerzo",
  noche: "cena",
};
const MEAL = `(${Object.keys(MEAL_WORDS).join("|")})`;
const LIKE = "(?:lo mismo|igual)(?: que| de)?";
/** "lo mismo que ayer", "igual que ayer", "lo de ayer". */
const SAME_MEAL = new RegExp(`^(?:${LIKE} ayer|lo de ayer)$`);
/** "lo mismo que anoche", "lo de anoche": la cena. */
const LAST_NIGHT = new RegExp(`^(?:${LIKE}|lo de) anoche$`);
/** "lo mismo que ayer en la cena", "igual que ayer al mediodia". */
const MEAL_AFTER = new RegExp(`^${LIKE} ayer (?:en|a|al|para|de|del) (?:el |la )?${MEAL}$`);
/** "lo mismo que el almuerzo de ayer", "la merienda de ayer", "lo del desayuno de ayer". */
const MEAL_BEFORE = new RegExp(`^(?:${LIKE} (?:en )?|lo del? )?(?:el |la )?${MEAL} de ayer$`);

/**
 * "Lo mismo que ayer" y parecidos, con el texto entero. Devuelve la comida de ayer que nombra, "misma" si no nombra
 * ninguna (la misma comida en la que se escribió), o null si no es este atajo. "Lo mismo que ayer y una coca" no lo es.
 */
export function parseYesterday(text: string): Meal | "misma" | null {
  const t = normalizeShortcutText(text);
  if (SAME_MEAL.test(t)) return "misma";
  if (LAST_NIGHT.test(t)) return "cena";
  const match = MEAL_AFTER.exec(t) ?? MEAL_BEFORE.exec(t);
  return match ? MEAL_WORDS[match[1]] : null;
}

/** Cuánto se comió, en una lectura de "cantidad + nombre". */
export type Amount =
  /** Veces la porción habitual del alimento. */
  | { kind: "porcion"; count: number }
  | { kind: "gramos"; grams: number }
  /** Veces una porción con nombre ("2 tazas"). `unit` es la palabra tal cual: el plural se compara después. */
  | { kind: "medida"; count: number; unit: string };

export type Reading = { name: string; amount: Amount };

const QUANTITY_WORDS: Record<string, number> = { un: 1, una: 1, uno: 1, medio: 0.5, media: 0.5, dos: 2, tres: 3, cuatro: 4, cinco: 5 };
const NUMBER = "(\\d+(?:[.,]\\d+)?)";
const QUANTITY = `(\\d+(?:[.,]\\d+)?|${Object.keys(QUANTITY_WORDS).join("|")})`;
/** 1 ml cuenta como 1 g (spec, sección 4). */
const GRAMS_UNIT = "(?:g|gr|grs|gramo|gramos|ml|cc)";
/** "200 g de arroz", "200g arroz". */
const GRAMS_BEFORE = new RegExp(`^${NUMBER} ?${GRAMS_UNIT} (?:de )?(.+)$`);
/** "arroz 200 g". */
const GRAMS_AFTER = new RegExp(`^(.+?) ${NUMBER} ?${GRAMS_UNIT}$`);
/** "2 tazas de leche", "una porcion de arroz". */
const MEASURE = new RegExp(`^${QUANTITY} ([a-z]+) de (.+)$`);
/** "2 tostadas con queso". */
const COUNTED = new RegExp(`^${QUANTITY} (.+)$`);

/**
 * Una entrada no puede superar los 5000 g (addEntry). Es el tope de la lectura; el de un atajo es menor
 * (SHORTCUT_MAX_GRAMS, en shortcuts.ts).
 */
const MAX_READING_GRAMS = 5000;
/** Más de 20 porciones es un error de tipeo o un número que no es una cantidad. */
const MAX_COUNT = 20;

/** "1,5" o "1.5" → 1,5; "1.500" → 1500, como se escribe en Argentina. */
function toNumber(text: string): number {
  return Number(/^\d{1,3}(?:\.\d{3})+$/.test(text) ? text.replace(/\./g, "") : text.replace(",", "."));
}

const quantity = (text: string) => QUANTITY_WORDS[text] ?? toNumber(text);

function validAmount(amount: Amount): boolean {
  if (amount.kind === "gramos") return amount.grams > 0 && amount.grams <= MAX_READING_GRAMS;
  return amount.count > 0 && amount.count <= MAX_COUNT;
}

/**
 * Las lecturas posibles de un texto como "cantidad + nombre", en orden: el texto entero como nombre (una porción),
 * gramos antes o después del nombre, una medida ("2 tazas de …") y una cantidad sola ("2 …"). Quien las usa se queda con
 * la primera cuyo nombre es un alimento.
 */
export function readings(text: string): Reading[] {
  const t = normalizeShortcutText(text);
  if (!t) return [];
  const out: Reading[] = [{ name: t, amount: { kind: "porcion", count: 1 } }];
  const before = GRAMS_BEFORE.exec(t);
  if (before) out.push({ name: before[2], amount: { kind: "gramos", grams: toNumber(before[1]) } });
  const after = GRAMS_AFTER.exec(t);
  if (after) out.push({ name: after[1], amount: { kind: "gramos", grams: toNumber(after[2]) } });
  const measure = MEASURE.exec(t);
  if (measure) out.push({ name: measure[3], amount: { kind: "medida", count: quantity(measure[1]), unit: measure[2] } });
  const counted = COUNTED.exec(t);
  if (counted) out.push({ name: counted[2], amount: { kind: "porcion", count: quantity(counted[1]) } });
  return out.filter((r) => validAmount(r.amount));
}

/** La palabra de una porción guardada, sin la cantidad: "1 taza" → "taza", "Pote" → "pote". */
export function servingWord(label: string): string {
  return normalizeShortcutText(label).replace(new RegExp(`^${QUANTITY} `), "");
}

/** "porción" y "unidad", en singular o plural: sin una porción con ese nombre, valen la porción habitual. */
export function isPortionWord(word: string): boolean {
  return sameWord(word, "porcion") || sameWord(word, "unidad");
}
