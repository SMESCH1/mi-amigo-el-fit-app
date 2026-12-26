import { textWords, wordVariants } from "@/foods/text";

/**
 * Un grupo de opciones que se excluyen entre sí. Cada opción es una lista de términos de una o dos palabras, en
 * minúscula, sin tildes y en singular masculino: el plural y el otro género se aceptan como en la búsqueda.
 */
export type ExclusiveGroup = { name: string; options: readonly (readonly string[])[] };

/**
 * Términos excluyentes (plan 9, idea de FoodKcalNotes): si el texto dice "hervido", un candidato "frito" lo contradice.
 * Salen de los nombres de ARGENFOODS ("Arroz, grano, blanco, pulido, hervido", "Leche de vaca, entera, fluida") y de
 * cómo se escribe una comida. "Asado" no está: en ARGENFOODS es el corte ("Vacuno, asado, fresco, crudo").
 */
export const EXCLUSIVE_GROUPS: readonly ExclusiveGroup[] = [
  {
    name: "crudo o cocido",
    options: [
      ["crudo"],
      ["cocido", "hervido", "frito", "horno", "parrilla", "plancha", "grillado", "vapor", "tostado", "guisado", "estofado", "salteado"],
    ],
  },
  { name: "cómo se cocinó", options: [["hervido", "vapor"], ["frito"], ["horno"], ["parrilla", "plancha", "grillado"]] },
  { name: "entero o descremado", options: [["entero"], ["descremado", "semidescremado"]] },
  { name: "con o sin azúcar", options: [["con azucar", "azucarado"], ["sin azucar", "zero", "diet"]] },
  { name: "light o común", options: [["light", "reducido", "liviano"], ["regular", "comun", "clasico"]] },
  { name: "fresco o seco", options: [["fresco"], ["seco", "desecado", "deshidratado"]] },
  { name: "fresco o de lata", options: [["fresco"], ["enlatado", "lata", "conserva"]] },
  { name: "integral o blanco", options: [["integral"], ["blanco", "refinado"]] },
  { name: "con o sin sal", options: [["con sal", "salado"], ["sin sal"]] },
  { name: "con o sin piel", options: [["con piel"], ["sin piel"]] },
  { name: "en polvo o líquido", options: [["polvo"], ["fluido", "liquido"]] },
];

/** Las variantes de cada palabra del texto, en orden. */
const variantsOf = (text: string) => textWords(text).map((w) => new Set(wordVariants(w)));

/** Si el texto tiene el término: sus palabras seguidas, cada una con alguna de sus variantes. */
function hasTerm(words: Set<string>[], term: string): boolean {
  const parts = term.split(" ");
  for (let i = 0; i + parts.length <= words.length; i++) {
    if (parts.every((part, j) => words[i + j].has(part))) return true;
  }
  return false;
}

/** Qué opciones del grupo nombra el texto (sus índices). */
function optionsIn(words: Set<string>[], group: ExclusiveGroup): number[] {
  return group.options.flatMap((terms, index) => (terms.some((term) => hasTerm(words, term)) ? [index] : []));
}

/**
 * El grupo en el que el nombre de un candidato contradice lo que se dijo, o null. Contradice si el texto nombra una o
 * más opciones del grupo y el candidato nombra otra, sin ninguna de las del texto. Un candidato que no nombra ninguna
 * opción del grupo no contradice: "Banana" no dice si es cruda.
 */
export function contradiction(said: string, candidateName: string): string | null {
  const text = variantsOf(said);
  const name = variantsOf(candidateName);
  for (const group of EXCLUSIVE_GROUPS) {
    const inText = optionsIn(text, group);
    if (inText.length === 0) continue;
    const inName = optionsIn(name, group);
    if (inName.length > 0 && !inName.some((option) => inText.includes(option))) return group.name;
  }
  return null;
}
