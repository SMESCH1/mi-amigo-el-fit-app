import { synonymAt, synonymsOfWord } from "@/foods/synonyms";
import { MIN_TYPO_LENGTH } from "@/foods/typos";
import { STOPWORDS, textWords, wordVariants, type Alternative } from "@/foods/text";

/** Una palabra de la búsqueda, o varias si forman un sinónimo ("judías verdes"), con lo que acepta en su lugar. */
export type QueryGroup = {
  /** Las palabras de la búsqueda que cubre, en minúscula y sin tildes. */
  words: readonly string[];
  /** La palabra con sus variantes de plural y de género, o los términos de su grupo de sinónimos. */
  alternatives: readonly Alternative[];
  /**
   * Lo que se escribió, con plural y género pero sin los sinónimos, más las correcciones de tipeo si las hay. Lo que
   * lo tiene va primero (H22 de la revisión del plan 10): "choclo" trae los choclos antes que el aceite de maíz.
   */
  written: readonly Alternative[];
  /**
   * La palabra, si se le pueden corregir errores de tipeo: una sola palabra, solo letras, de 4 o más y fuera de la tabla
   * de sinónimos (esas están bien escritas). Si no, null.
   */
  typoWord: string | null;
};

/** Las palabras de la búsqueda, plegadas y sin artículos ni preposiciones, salvo que no haya otra. */
export function contentWords(input: string): string[] {
  const words = textWords(input);
  const content = words.filter((w) => !STOPWORDS.has(w));
  return content.length > 0 ? content : words;
}

/** Arma un grupo por palabra; un sinónimo de varias palabras ("crema de leche") es un solo grupo. */
export function parseQuery(input: string): QueryGroup[] {
  const words = contentWords(input);
  const groups: QueryGroup[] = [];
  let i = 0;
  while (i < words.length) {
    const synonym = synonymAt(words, i);
    if (synonym) {
      const covered = words.slice(i, i + synonym.length);
      groups.push({ words: covered, alternatives: synonym.alternatives, written: [covered.map(wordVariants)], typoWord: null });
      i += synonym.length;
      continue;
    }
    const word = words[i];
    const typoWord = word.length >= MIN_TYPO_LENGTH && /^\p{L}+$/u.test(word) ? word : null;
    const alternatives: Alternative[] = [[wordVariants(word)]];
    groups.push({ words: [word], alternatives, written: alternatives, typoWord });
    i += 1;
  }
  return groups;
}

/** Cada forma va como prefijo y entre comillas: así las comillas y los operadores (OR, NOT, NEAR) del usuario no se interpretan. */
const prefix = (form: string) => `"${form}"*`;
const anyOf = (parts: readonly string[]) => (parts.length === 1 ? parts[0] : `(${parts.join(" OR ")})`);
const allOf = (parts: readonly string[]) => (parts.length === 1 ? parts[0] : `(${parts.join(" AND ")})`);

/** La expresión FTS5 de un grupo: cualquiera de sus alternativas. */
export function groupMatch(group: QueryGroup): string {
  const parts: string[] = [];
  for (const alternative of group.alternatives) {
    if (alternative.length === 1) parts.push(...alternative[0].map(prefix));
    else parts.push(allOf(alternative.map((forms) => anyOf(forms.map(prefix)))));
  }
  return anyOf([...new Set(parts)]);
}

/** La consulta FTS5 que exige todos los grupos. */
export function toFtsQuery(groups: readonly QueryGroup[]): string {
  return groups.map(groupMatch).join(" AND ");
}

/**
 * Convierte texto libre en una consulta FTS5 (spec 5.3). Cada palabra acepta su plural, el otro género y sus
 * sinónimos, y se exigen todas salvo artículos y preposiciones. Los errores de tipeo se corrigen después, con el
 * vocabulario de la base (`searchFoodMatches`).
 */
export function buildFtsQuery(input: string): string | null {
  const groups = parseQuery(input);
  return groups.length === 0 ? null : toFtsQuery(groups);
}

/** Los grupos solo con lo que se escribió (`written`), sin los sinónimos. */
export function writtenOnly(groups: readonly QueryGroup[]): QueryGroup[] {
  return groups.map((g) => ({ ...g, alternatives: g.written }));
}

/**
 * El grupo con las correcciones de tipeo como alternativas. Una corrección que es de la tabla trae sus sinónimos; la
 * corrección misma cuenta como lo escrito.
 */
export function withCorrections(group: QueryGroup, corrections: readonly string[]): QueryGroup {
  const extra = corrections.flatMap((term): Alternative[] => synonymsOfWord(term) ?? [[[term]]]);
  const written = corrections.map((term): Alternative => [[term]]);
  return { ...group, alternatives: [...group.alternatives, ...extra], written: [...group.written, ...written], typoWord: null };
}
