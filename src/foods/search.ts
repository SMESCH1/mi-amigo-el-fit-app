import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { foodsFts } from "@/db/fts";
import { foods } from "@/db/schema";
import { buildFtsQuery, groupMatch, parseQuery, toFtsQuery, withCorrections, writtenOnly, type QueryGroup } from "@/foods/query";
import type { Food } from "@/foods/repo";
import { SYNONYM_WORDS } from "@/foods/synonyms";
import { STOPWORDS } from "@/foods/text";
import { closestTerms, type VocabTerm } from "@/foods/typos";

/**
 * Las palabras que exige la búsqueda: sin artículos ni preposiciones. Con un texto que solo tiene de esas ("de la"),
 * ninguna. Sirve para decidir qué nombre vale la pena aprender (plan 9, H13 y H15).
 */
export function contentWords(input: string): string[] {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOPWORDS.has(w));
}

/** 0: propios y estimaciones verificadas. 1: las tablas y Open Food Facts. 2: estimaciones sin verificar. */
const tier = sql<number>`CASE
  WHEN ${foods.source} = 'custom' OR (${foods.source} = 'llm' AND ${foods.verified} = 1) THEN 0
  WHEN ${foods.source} = 'llm' THEN 2
  ELSE 1 END`;

/**
 * Dentro del nivel 1 y a igual uso: ARGENFOODS, después Open Food Facts y la USDA al final (plan 10). Así la USDA
 * nunca tapa a la tabla argentina, salvo que el usuario use más el de la USDA.
 */
const sourceRank = sql<number>`CASE ${foods.source} WHEN 'off' THEN 1 WHEN 'usda' THEN 2 ELSE 0 END`;

const clampLimit = (limit: number) => (Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 1);

const lastUsedDesc = sql`${foods.lastUsedAt} DESC NULLS LAST`;

export type SearchResult = {
  foods: Food[];
  /** true si ninguno tiene todas las palabras: son los que tienen al menos la mitad, primero los que tienen más. */
  partial: boolean;
  /**
   * true si salen de corregir un error de tipeo: alguna palabra no encontraba nada y se cambió por las más cercanas.
   * No es lo que se escribió, y puede ser otro alimento ("mate" → "Mote"): la lista lo avisa (H21).
   */
  corrected: boolean;
};

export type SearchOptions = {
  /**
   * Lo parcial pide al menos la mitad de las palabras. Si eso da menos que `minPartialWords`, no hay parcial: con 2,
   * dos palabras no traen lo que tiene una sola ("licuado de banana" no trae "Banana"). Por defecto, 1.
   */
  minPartialWords?: number;
};

function matchQuery(db: Db, query: string, limit: number): Food[] {
  return db
    .select({ food: foods })
    .from(foodsFts)
    .innerJoin(foods, eq(foods.id, foodsFts.foodId))
    .where(sql`foods_fts MATCH ${query}`)
    .orderBy(tier, desc(foods.useCount), lastUsedDesc, sourceRank, sql`bm25(foods_fts)`, desc(foods.id))
    .limit(limit)
    .all()
    .map((r) => r.food);
}

/**
 * Los que tienen todas las palabras. Primero los que las tienen como se escribieron (con plural y género) y, en los
 * lugares que quedan, los que las tienen por un sinónimo, sin repetir (H22 de la revisión del plan 10). Si no, bm25
 * favorece los nombres cortos: "choclo" traía primero "Aceite de maíz", y "fideos", "Wasabi, pasta".
 */
function matchAll(db: Db, groups: readonly QueryGroup[], limit: number): Food[] {
  const writtenQuery = toFtsQuery(writtenOnly(groups));
  const fullQuery = toFtsQuery(groups);
  const first = matchQuery(db, writtenQuery, limit);
  if (first.length >= limit || writtenQuery === fullQuery) return first;
  const seen = new Set(first.map((f) => f.id));
  // Se piden de más: los de la primera consulta también están en esta.
  const rest = matchQuery(db, fullQuery, limit + first.length).filter((f) => !seen.has(f.id));
  return [...first, ...rest].slice(0, limit);
}

/** Los que tienen al menos `minHits` grupos, ordenados por cuántos tienen. */
function matchMost(db: Db, groups: readonly QueryGroup[], limit: number, minHits: number): Food[] {
  const perGroup = groups.map((g) => sql`SELECT food_id FROM foods_fts WHERE foods_fts MATCH ${groupMatch(g)}`);
  const hits = sql`(SELECT food_id, count(*) AS hits FROM (${sql.join(perGroup, sql` UNION ALL `)}) GROUP BY food_id) AS h`;
  return db
    .select({ food: foods })
    .from(foods)
    .innerJoin(hits, sql`h.food_id = ${foods.id}`)
    .where(sql`h.hits >= ${minHits}`)
    .orderBy(sql`h.hits DESC`, tier, desc(foods.useCount), lastUsedDesc, sourceRank, desc(foods.id))
    .limit(limit)
    .all()
    .map((r) => r.food);
}

function hasMatch(db: Db, group: QueryGroup): boolean {
  return db.get(sql`SELECT 1 FROM foods_fts WHERE foods_fts MATCH ${groupMatch(group)} LIMIT 1`) !== undefined;
}

/** Las palabras del índice con en cuántos alimentos están (`foods_fts_vocab`, migración del plan 10). */
function readVocabulary(db: Db): VocabTerm[] {
  return db.all<{ term: string; doc: number }>(sql`SELECT term, doc FROM foods_fts_vocab`).map((r) => ({ term: r.term, docs: r.doc }));
}

/**
 * Corrige las palabras que no encuentran nada con las más cercanas del índice o de la tabla de sinónimos
 * ("bannana" → banana). null si no hay nada que corregir.
 */
function correctTypos(db: Db, groups: readonly QueryGroup[]): QueryGroup[] | null {
  const targets = groups.filter((g) => g.typoWord !== null && !hasMatch(db, g));
  if (targets.length === 0) return null;
  const vocabulary = [...readVocabulary(db), ...SYNONYM_WORDS.map((term) => ({ term, docs: 0 }))];
  let changed = false;
  const corrected = groups.map((g) => {
    if (!targets.includes(g) || g.typoWord === null) return g;
    const terms = closestTerms(g.typoWord, vocabulary);
    if (terms.length === 0) return g;
    changed = true;
    return withCorrections(g, terms);
  });
  return changed ? corrected : null;
}

/**
 * Búsqueda de la spec 5.3 con lo del plan 10, en este orden:
 * 1. todas las palabras, con plural, género y sinónimos; primero lo escrito y después los sinónimos;
 * 2. si no hay nada, corrige los errores de tipeo y vuelve a exigir todas (`corrected`);
 * 3. si sigue sin haber nada y hay dos palabras o más, los que tienen al menos la mitad (`partial`).
 */
export function searchFoodMatches(db: Db, input: string, limit = 20, { minPartialWords = 1 }: SearchOptions = {}): SearchResult {
  const groups = parseQuery(input);
  if (groups.length === 0) return { foods: [], partial: false, corrected: false };
  const max = clampLimit(limit);
  const exact = matchAll(db, groups, max);
  if (exact.length > 0) return { foods: exact, partial: false, corrected: false };
  const fixedGroups = correctTypos(db, groups);
  if (fixedGroups) {
    const fixed = matchAll(db, fixedGroups, max);
    if (fixed.length > 0) return { foods: fixed, partial: false, corrected: true };
  }
  const final = fixedGroups ?? groups;
  const minHits = Math.ceil(final.length / 2);
  if (final.length < 2 || minHits < minPartialWords) return { foods: [], partial: false, corrected: false };
  const most = matchMost(db, final, max, minHits);
  return { foods: most, partial: true, corrected: fixedGroups !== null && most.length > 0 };
}

export function searchFoods(db: Db, input: string, limit = 20): Food[] {
  return searchFoodMatches(db, input, limit).foods;
}

/**
 * Si buscar `input` encuentra ese alimento, sin mirar el orden ni el límite (plan 9: aprender un nombre solo si hace
 * falta). Busca con todas las palabras y los sinónimos; no corrige tipeos ni usa lo parcial.
 */
export function searchFinds(db: Db, input: string, foodId: number): boolean {
  const match = buildFtsQuery(input);
  if (!match) return false;
  return (
    db
      .select({ foodId: foodsFts.foodId })
      .from(foodsFts)
      .where(and(eq(foodsFts.foodId, foodId), sql`foods_fts MATCH ${match}`))
      .get() !== undefined
  );
}

export function recentFoods(db: Db, limit = 10): Food[] {
  return db.select().from(foods).where(gt(foods.useCount, 0)).orderBy(lastUsedDesc, desc(foods.id)).limit(clampLimit(limit)).all();
}

export function frequentFoods(db: Db, limit = 10): Food[] {
  return db
    .select()
    .from(foods)
    .where(gt(foods.useCount, 0))
    .orderBy(desc(foods.useCount), lastUsedDesc, desc(foods.id))
    .limit(clampLimit(limit))
    .all();
}
