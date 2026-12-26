export type Macros = { kcal: number; proteinG: number; carbsG: number; fatG: number };

export const ZERO_MACROS: Readonly<Macros> = Object.freeze({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** `per100g` son valores por 100 g; devuelve los macros de `grams` gramos. */
export function macrosForGrams(per100g: Macros, grams: number): Macros {
  const factor = grams / 100;
  return {
    kcal: round1(per100g.kcal * factor),
    proteinG: round1(per100g.proteinG * factor),
    carbsG: round1(per100g.carbsG * factor),
    fatG: round1(per100g.fatG * factor),
  };
}

export function sumMacros(items: readonly Macros[]): Macros {
  const total = items.reduce<Macros>(
    (acc, m) => ({
      kcal: acc.kcal + m.kcal,
      proteinG: acc.proteinG + m.proteinG,
      carbsG: acc.carbsG + m.carbsG,
      fatG: acc.fatG + m.fatG,
    }),
    { ...ZERO_MACROS },
  );
  return {
    kcal: round1(total.kcal),
    proteinG: round1(total.proteinG),
    carbsG: round1(total.carbsG),
    fatG: round1(total.fatG),
  };
}

/** Kcal a partir de los macros, con los factores de Atwater (4/4/9). */
export function atwaterKcal(m: Omit<Macros, "kcal">): number {
  return 4 * m.proteinG + 4 * m.carbsG + 9 * m.fatG;
}
