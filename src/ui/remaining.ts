export type Remaining = {
  /** true si lo comido superó la meta. */
  over: boolean;
  /** Lo que queda o, si over, lo que sobra. Siempre ≥ 0. */
  kcal: number;
};

/** "Te quedan" = meta − comido. Redondea cada término para que la cuenta que se muestra cierre. */
export function remainingKcal(goalKcal: number, eatenKcal: number): Remaining {
  const diff = Math.round(goalKcal) - Math.round(eatenKcal);
  return diff < 0 ? { over: true, kcal: -diff } : { over: false, kcal: diff };
}
