import "server-only";
import type { Db } from "@/db/client";
import type { OffPrefill } from "@/foods/off";
import { findLabelJob, parseLabelContext, type LabelContext } from "@/llm/label-job";
import { parseLabelValues } from "@/llm/label-reading";

/** Lo que precarga el alta: los campos de Open Food Facts, más la porción. */
export type LabelPrefill = OffPrefill & { defaultServingG: number | null };
export type LabelStatus = "reading" | "waiting" | "done" | "failed";
/** Una foto de la etiqueta para el alta (plan 7). Ni el error interno ni la foto llegan a la pantalla. */
export type LabelView = { id: number; status: LabelStatus; context: LabelContext; prefill: LabelPrefill | null };

/** Sin terminar a los 5 minutos: el worker no está o tiene cola. El alta deja de esperar (decisión 9). */
const WAITING_AFTER_MS = 5 * 60_000;

export function getLabelView(db: Db, id: number, now: Date = new Date()): LabelView | null {
  const job = findLabelJob(db, id);
  if (!job) return null;
  const base = { id: job.id, context: parseLabelContext(job.inputText), prefill: null };
  if (job.status === "failed") return { ...base, status: "failed" };
  if (job.status === "done") {
    const values = parseLabelValues(job.resultJson);
    if (!values) return { ...base, status: "failed" };
    const { name, brand, kcal, proteinG, carbsG, fatG, servingG } = values;
    return { ...base, status: "done", prefill: { name, brand, kcal, proteinG, carbsG, fatG, defaultServingG: servingG } };
  }
  return { ...base, status: now.getTime() - Date.parse(job.createdAt) > WAITING_AFTER_MS ? "waiting" : "reading" };
}

/** Lo leído en la foto manda; lo que no se vio (el nombre, la marca) puede venir de Open Food Facts (decisión 4). */
export function mergePrefill(off: OffPrefill | null, label: LabelPrefill | null): LabelPrefill | null {
  if (!label) return off ? { ...off, defaultServingG: null } : null;
  return {
    name: label.name ?? off?.name ?? null,
    brand: label.brand ?? off?.brand ?? null,
    kcal: label.kcal ?? off?.kcal ?? null,
    proteinG: label.proteinG ?? off?.proteinG ?? null,
    carbsG: label.carbsG ?? off?.carbsG ?? null,
    fatG: label.fatG ?? off?.fatG ?? null,
    defaultServingG: label.defaultServingG,
  };
}
