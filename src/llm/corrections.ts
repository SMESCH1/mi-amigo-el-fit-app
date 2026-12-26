import { eq } from "drizzle-orm";
import { inTransaction, type Db } from "@/db/client";
import { foodAliases, foods } from "@/db/schema";
import { changeEntryFood, getEntry, type DiaryEntry } from "@/diary/entries";
import { isOwnFood } from "@/foods/own";
import { addAlias, listAliases } from "@/foods/repo";
import { contentWords, searchFinds } from "@/foods/search";
import { compareText } from "@/lib/sort";
import { entryReading } from "@/llm/parse-result";

/** El mismo tope que "Otro nombre" en Ajustes (aliasSchema). */
const MAX_ALIAS = 60;
/**
 * Con más palabras ya es un plato con su guarnición ("milanesa napolitana con papas fritas"). Aprendido, la búsqueda de
 * "papas fritas" devolvería la milanesa (H13 de la revisión del plan 9).
 */
const MAX_ALIAS_WORDS = 3;

/**
 * El nombre que leyó Claude como se aprende: sin espacios de más y en minúscula. null si no sirve como otro nombre:
 * - con caracteres de control o invisibles (H15): no se podría borrar desde Ajustes;
 * - de más de 60 letras;
 * - sin palabras para buscar, solo con números o con más de 3 (H13 y H15). Las palabras vacías ("de", "con", "la") no
 *   cuentan, como en la búsqueda: "fideos con tuco" son dos.
 */
export function learnableAlias(nombre: string): string | null {
  const trimmed = nombre.trim();
  if (/[\p{Cc}\p{Cf}]/u.test(trimmed)) return null;
  const alias = trimmed.replace(/\s+/g, " ").toLowerCase();
  if (!alias || alias.length > MAX_ALIAS) return null;
  const words = contentWords(alias);
  if (words.length === 0 || words.length > MAX_ALIAS_WORDS) return null;
  if (words.every((w) => /^\p{N}+$/u.test(w))) return null;
  return alias;
}

/**
 * El nombre que hay que aprender al cambiar el alimento de una entrada, o null. Solo si la entrada estaba sin revisar,
 * salió de un texto libre y el alimento cambia, si el nombre sirve (learnableAlias) y si buscarlo todavía no encuentra
 * el alimento elegido.
 */
function aliasToLearn(db: Db, before: DiaryEntry, foodId: number): string | null {
  if (before.status !== "sin_revisar" || before.foodId === foodId) return null;
  const reading = entryReading(db, before);
  const alias = reading ? learnableAlias(reading.nombre) : null;
  if (alias === null || searchFinds(db, alias, foodId)) return null;
  return alias;
}

/**
 * "Cambiar alimento" (spec 8.2) que aprende de la corrección (plan 9): el nombre que buscó Claude queda como otro nombre
 * del alimento elegido, así la próxima vez la búsqueda lo encuentra y es candidato. Cambiar y aprender van en una
 * transacción. Devuelve la entrada y el nombre aprendido, si hubo uno: la pantalla lo dice y deja deshacerlo (H13).
 */
export function changeEntryFoodLearning(
  db: Db,
  id: number,
  foodId: number,
  options: { grams?: number; now?: string } = {},
): { entry: DiaryEntry; alias: string | null } {
  return inTransaction(db, () => {
    const before = getEntry(db, id);
    const entry = changeEntryFood(db, id, foodId, options);
    const alias = before ? aliasToLearn(db, before, foodId) : null;
    return { entry, alias: alias !== null && addAlias(db, foodId, alias) ? alias : null };
  });
}

/** Un nombre aprendido, para Ajustes > Nombres aprendidos. */
export type LearnedAliasRow = { foodId: number; foodName: string; alias: string };

/**
 * Los nombres aprendidos de los alimentos de ARGENFOODS y Open Food Facts (H13), por nombre y alimento, en orden
 * alfabético castellano. La tabla no distingue un otro nombre aprendido de uno cargado a mano, y marcarlo pediría una
 * migración de food_aliases (y rehacer los triggers de foods_fts). No hace falta: Ajustes deja cargar otros nombres solo
 * a los alimentos propios, así que en los demás solo pueden venir de aprender. Los de los propios, aprendidos o no, se
 * ven y se borran en su edición (Ajustes > Alimentos propios).
 */
export function listLearnedAliases(db: Db): LearnedAliasRow[] {
  return db
    .select({ foodId: foodAliases.foodId, foodName: foods.name, source: foods.source, alias: foodAliases.alias })
    .from(foodAliases)
    .innerJoin(foods, eq(foods.id, foodAliases.foodId))
    .all()
    .filter((row) => !isOwnFood(row))
    .map(({ foodId, foodName, alias }) => ({ foodId, foodName, alias }))
    .sort((a, b) => compareText(a.alias, b.alias) || compareText(a.foodName, b.foodName) || a.foodId - b.foodId);
}

/** El aviso de un nombre aprendido: qué nombre y de qué alimento, y si todavía lo tiene. */
export type LearnedAlias = { foodId: number; alias: string; active: boolean };

/**
 * Después de cambiar el alimento de una entrada (H13): el nombre que se aprendió con ese cambio, para decir "Aprendí
 * «…»" con "Deshacer". `active` es false si ya no es otro nombre del alimento (se deshizo). null si la entrada no salió
 * de un texto libre o el nombre no se podía aprender.
 */
export function learnedAliasFor(db: Db, entryId: number): LearnedAlias | null {
  const entry = getEntry(db, entryId);
  const reading = entry ? entryReading(db, entry) : null;
  const alias = reading ? learnableAlias(reading.nombre) : null;
  if (!entry || alias === null) return null;
  return { foodId: entry.foodId, alias, active: listAliases(db, entry.foodId).includes(alias) };
}
