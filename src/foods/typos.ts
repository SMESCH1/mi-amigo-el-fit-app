/** Una palabra del índice de búsqueda (fts5vocab) y en cuántos alimentos está. */
export type VocabTerm = { term: string; docs: number };

/** Palabras más cortas no se corrigen: con tres letras, casi cualquier otra palabra corta está a un error. */
export const MIN_TYPO_LENGTH = 4;

/** Cuántos errores se toleran: ninguno con menos de 4 letras, 1 hasta 7 letras y 2 desde 8. */
export function maxTypos(word: string): number {
  if (word.length < MIN_TYPO_LENGTH) return 0;
  return word.length >= 8 ? 2 : 1;
}

/**
 * Distancia de edición con transposiciones (Damerau-Levenshtein restringida): cada letra de más, de menos, cambiada
 * o dos letras vecinas invertidas cuentan 1. "bannana" → "banana" y "lehce" → "leche" están a 1.
 * Corta apenas pasa `max`: entonces devuelve `max + 1`.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prevPrev: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, prevPrev[j - 2] + 1);
      row.push(value);
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) return max + 1;
    prevPrev = prev;
    prev = row;
  }
  return Math.min(prev[b.length], max + 1);
}

/** ¿`b` es `a` con dos letras vecinas invertidas, y nada más? "lehce" y "leche", sí. */
export function isTransposition(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  return i + 1 < a.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/** Hasta este largo, cambiar la primera letra casi siempre da otra palabra: "mate" no es "paté", "faina" no es "vaina". */
const SHORT_WORD = 5;

/**
 * Con 4 o 5 letras, una corrección vale solo si coincide la primera letra o si el error es una transposición (H21 de la
 * revisión del plan 10). `compared` es la palabra del vocabulario, o su principio si se comparó así.
 */
function plausibleFix(word: string, compared: string): boolean {
  return word.length > SHORT_WORD || word[0] === compared[0] || isTransposition(word, compared);
}

/**
 * Las palabras del vocabulario más cercanas a `word` (sin tildes, como el vocabulario): solo las de la menor distancia
 * encontrada, de las más frecuentes a las menos, y como mucho `limit`. Una palabra más larga del vocabulario también
 * se compara por su principio, para lo que se está escribiendo: "manzsn" encuentra "manzana". Eso, desde 5 letras.
 * Con 4 o 5 letras, solo si coincide la primera letra o si el error es una transposición (`plausibleFix`).
 * Si la palabra está tal cual en el vocabulario, no hay nada que corregir.
 */
export function closestTerms(word: string, vocabulary: readonly VocabTerm[], limit = 5): string[] {
  const max = maxTypos(word);
  if (max === 0 || vocabulary.some((v) => v.term === word)) return [];
  const best = new Map<string, { distance: number; docs: number }>();
  for (const { term, docs } of vocabulary) {
    let compared = term;
    let distance = editDistance(word, term, max);
    if (distance > max && word.length >= 5 && term.length > word.length) {
      compared = term.slice(0, word.length);
      distance = editDistance(word, compared, max);
    }
    if (distance > max || !plausibleFix(word, compared)) continue;
    const seen = best.get(term);
    if (!seen || distance < seen.distance || (distance === seen.distance && docs > seen.docs)) best.set(term, { distance, docs });
  }
  const found = [...best].map(([term, v]) => ({ term, ...v }));
  if (found.length === 0) return [];
  const minDistance = Math.min(...found.map((f) => f.distance));
  return found
    .filter((f) => f.distance === minDistance)
    .sort((x, y) => y.docs - x.docs || (x.term < y.term ? -1 : x.term > y.term ? 1 : 0))
    .slice(0, limit)
    .map((f) => f.term);
}
