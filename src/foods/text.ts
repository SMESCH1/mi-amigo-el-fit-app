/**
 * Palabras de los nombres de alimentos. La búsqueda arma con wordVariants su consulta de FTS5; los términos
 * excluyentes, los atajos del texto libre y la evaluación (plan 9) comparan nombres sin FTS con el resto.
 */

/** Artículos, preposiciones y conjunciones: no ayudan a encontrar un alimento y exigirlas deja afuera resultados. */
export const STOPWORDS: ReadonlySet<string> = new Set([
  "a", "al", "con", "de", "del", "e", "el", "en", "la", "las", "lo", "los", "o", "para", "por", "u", "un", "una", "y",
]);

/**
 * Lo que se acepta en lugar de una palabra de la búsqueda: palabras que tienen que estar todas, y cada una con las
 * formas que vale (como prefijo). "hervido" es `[["hervido", "hervida"]]`; "bebida cola", `[["bebida"], ["cola"]]`.
 */
export type Alternative = readonly (readonly string[])[];

/** Singulares posibles de una palabra en plural: huevos → huevo, panes → pan, nueces → nuez. */
export function singulars(word: string): string[] {
  const out: string[] = [];
  if (word.length >= 5 && word.endsWith("ces")) out.push(`${word.slice(0, -3)}z`);
  if (word.length >= 5 && word.endsWith("es")) out.push(word.slice(0, -2));
  if (word.length >= 4 && word.endsWith("s")) out.push(word.slice(0, -1));
  return out;
}

/** La palabra, sus singulares y, para las que terminan en o/a, el otro género (frito ↔ frita). */
export function wordVariants(word: string): string[] {
  const forms = new Set([word, ...singulars(word)]);
  for (const form of [...forms]) {
    if (form.length >= 4 && /[oa]$/.test(form)) forms.add(`${form.slice(0, -1)}${form.endsWith("o") ? "a" : "o"}`);
  }
  return [...forms];
}

/** Minúsculas, sin tildes ni diéresis (la ñ queda como n). */
export function foldText(text: string): string {
  return text.normalize("NFKC").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Las palabras de un texto, plegado y sin signos. */
export function textWords(text: string): string[] {
  return foldText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** La misma palabra salvo plural y género, como en la búsqueda: "fritas" y "frito", "panes" y "pan". */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const variants = new Set(wordVariants(a));
  return wordVariants(b).some((v) => variants.has(v));
}

/** El mismo nombre: las mismas palabras, en el mismo orden, salvo plural, género, tildes, mayúsculas y signos. */
export function sameName(a: string, b: string): boolean {
  return sameWords(a, b, sameWord);
}

/** La misma palabra salvo plural, sin cambio de género: "panes" y "pan" sí; "coca" y "coco", no. */
function sameWordInNumber(a: string, b: string): boolean {
  if (a === b) return true;
  const forms = new Set([a, ...singulars(a)]);
  return [b, ...singulars(b)].some((f) => forms.has(f));
}

/**
 * El mismo nombre para un atajo del texto libre (ADR-0013, "nombre exacto"): como sameName, pero sin cambio de género.
 * Un atajo carga en "ok" sin pasar por Claude, así que "una coca" no puede ser "Coco" ni "frutas secas", "Frutos
 * secos" (H14 de la revisión del plan 9). El plural sí: "tostadas con queso" es "Tostada con queso".
 */
export function sameShortcutName(a: string, b: string): boolean {
  return sameWords(a, b, sameWordInNumber);
}

function sameWords(a: string, b: string, same: (x: string, y: string) => boolean): boolean {
  const wa = textWords(a);
  const wb = textWords(b);
  return wa.length > 0 && wa.length === wb.length && wa.every((w, i) => same(w, wb[i]));
}
