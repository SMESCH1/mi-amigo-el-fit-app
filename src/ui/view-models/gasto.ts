import "server-only";
import type { MeasuredGoals, MeasuredGoalsState } from "@/profile/measured-goals";

/**
 * La tarjeta "Gasto estimado" de Progreso (plan 11). measuredGoalsState ya devuelve solo números y textos, sin filas.
 * Se lee en la misma foto que el resto de Progreso: `ProgresoView.gasto` (revisión del plan 11, H33).
 */
export type GastoView = MeasuredGoalsState;
/** Las metas que dejaría "Usar este gasto". */
export type MeasuredGoalsView = MeasuredGoals;
