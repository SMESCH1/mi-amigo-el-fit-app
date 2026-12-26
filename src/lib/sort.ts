/** Orden alfabético en castellano: sin distinguir mayúsculas ni tildes, con la ñ después de la n. */
const collator = new Intl.Collator("es", { sensitivity: "base" });

/** Por nombre y, si empatan, por id: el mismo orden en cada llamada. SQLite ordena por bytes y deja "ñoquis" después de "zapallo". */
export function compareByName(a: { name: string; id: number }, b: { name: string; id: number }): number {
  return collator.compare(a.name, b.name) || a.id - b.id;
}

/** Dos textos en orden alfabético castellano, como compareByName. */
export function compareText(a: string, b: string): number {
  return collator.compare(a, b);
}
