import { foldText, singulars, STOPWORDS, textWords, type Alternative } from "@/foods/text";

/**
 * Sinónimos de la búsqueda (plan 10, spec 5.3). Cada grupo junta formas de nombrar lo mismo: la del Río de la Plata,
 * la de otros países que puede traer un nombre (o escribir alguien) y las cocciones equivalentes.
 *
 * - **Forma:** en singular y, si tiene género, en masculino. Un término que termina en o acepta también la a
 *   (hervido, hervida). Las palabras vacías no cuentan: "crema de leche" pide "crema" y "leche".
 * - **Varias palabras:** se exigen todas, en cualquier orden ("bebida cola" encuentra "Bebida cola, gaseosa").
 * - **Criterio para sumar uno:** que sea el mismo alimento o la misma cocción. Lo parecido ("frito" y "salteado") no va:
 *   la lista y los candidatos de Claude se llenarían de otros alimentos. Lo ambiguo tampoco: "batido" (de licuado) es
 *   también "batida", y "licuado de banana" traía "Manteca batida" (H24 de la revisión del plan 10).
 * - **Una palabra suelta va en un solo grupo** (lo controla un test).
 */
export const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  // Cocción y estado
  ["cocido", "hervido"],
  ["horno", "horneado"],
  ["parrilla", "grillado"],
  ["plancha", "sartén"],
  ["guisado", "estofado", "braseado"],
  ["lata", "enlatado", "conserva"],
  ["descremado", "desnatado"],
  ["picado", "molido"],
  // Frutas
  ["frutilla", "fresa"],
  ["durazno", "melocotón"],
  ["damasco", "albaricoque", "chabacano"],
  ["ananá", "piña"],
  ["banana", "plátano"],
  ["pomelo", "toronja"],
  ["palta", "aguacate"],
  // Verduras y legumbres
  ["choclo", "maíz", "elote"],
  ["zapallo", "calabaza"],
  ["zapallito", "calabacín", "zucchini"],
  ["poroto", "frijol", "judía", "alubia"],
  ["chaucha", "judía verde", "ejote", "vainita"],
  ["arveja", "guisante", "chícharo"],
  ["papa", "patata"],
  ["batata", "camote", "boniato"],
  ["morrón", "pimiento"],
  ["remolacha", "betabel", "betarraga"],
  ["verdeo", "cebollín", "cebolleta"],
  ["mandioca", "yuca"],
  ["soja", "soya"],
  // Carnes
  ["vacuno", "res", "bovino"],
  ["cerdo", "chancho", "porcino"],
  ["panceta", "tocino", "bacon"],
  ["mondongo", "callo"],
  ["camarón", "gamba"],
  // Lácteos, panificados y bebidas
  ["manteca", "mantequilla"],
  ["crema de leche", "nata"],
  ["yogur", "yogurt", "yoghurt"],
  ["maní", "cacahuate", "cacahuete"],
  ["galletita", "galleta"],
  ["fideo", "pasta"],
  ["medialuna", "croissant"],
  ["pan lactal", "pan de molde"],
  ["copo", "hojuela"],
  ["jugo", "zumo"],
  ["gaseosa", "bebida cola", "coca", "refresco"],
  ["cerveza", "birra"],
  ["edulcorante", "endulzante"],
];

/** Un término de la tabla, normalizado: sus palabras en minúscula, sin tildes y sin palabras vacías. */
type Term = readonly string[];

const GROUPS: readonly (readonly Term[])[] = SYNONYM_GROUPS.map((group) =>
  group.map((text) => textWords(text).filter((w) => !STOPWORDS.has(w))),
);

/** Las formas que acepta una palabra de la tabla: ella y, si termina en o, la terminada en a (hervido, hervida). */
export function termForms(word: string): string[] {
  return word.length >= 4 && word.endsWith("o") ? [word, `${word.slice(0, -1)}a`] : [word];
}

/**
 * ¿La palabra de la búsqueda es esa palabra de la tabla? Vale en plural y, si la de la tabla termina en o, terminada
 * en a. Al revés no: "coco" no es "coca".
 */
function isTableWord(queryWord: string, tableWord: string): boolean {
  const folded = foldText(queryWord);
  const forms = termForms(tableWord);
  return [folded, ...singulars(folded)].some((f) => forms.includes(f));
}

function alternativesOf(group: readonly Term[]): Alternative[] {
  return group.map((term) => term.map(termForms));
}

export type SynonymMatch = {
  /** Cuántas palabras de la búsqueda cubre: 1, o más si es un término de varias palabras. */
  length: number;
  /** Todos los términos del grupo, cada uno con sus formas. */
  alternatives: Alternative[];
};

/**
 * El término más largo de la tabla que empieza en `words[i]`. `words` son las palabras de la búsqueda sin las vacías.
 * "judías verdes" es "judía verde" (chaucha) y no "judía" (poroto).
 */
export function synonymAt(words: readonly string[], i: number): SynonymMatch | null {
  let best: { length: number; group: readonly Term[] } | null = null;
  for (const group of GROUPS) {
    for (const term of group) {
      if (term.length <= (best?.length ?? 0) || i + term.length > words.length) continue;
      if (term.every((tableWord, k) => isTableWord(words[i + k], tableWord))) best = { length: term.length, group };
    }
  }
  return best ? { length: best.length, alternatives: alternativesOf(best.group) } : null;
}

/** Las palabras sueltas de la tabla, sin tildes: un error de tipeo también se corrige hacia ellas ("aguacte"). */
export const SYNONYM_WORDS: readonly string[] = [
  ...new Set(GROUPS.flatMap((group) => group.filter((term) => term.length === 1).map((term) => term[0]))),
];

/** Si `word` es una palabra suelta de la tabla, los términos de su grupo; si no, null. */
export function synonymsOfWord(word: string): Alternative[] | null {
  return synonymAt([word], 0)?.alternatives ?? null;
}
