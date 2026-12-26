"use server";

import "server-only";
import { refresh } from "next/cache";
import { todayAR } from "@/lib/dates";
import { applyMeasuredGoals } from "@/profile/measured-goals";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { formValues, measuredGoalsSchema } from "@/server/schemas";

/**
 * "Usar este gasto" (plan 11): las metas de la calculadora sobre el gasto medido, con el mismo objetivo, quedan
 * vigentes desde hoy. Del formulario salen solo las kcal que vio el usuario; todo lo demás se recalcula en el servidor.
 * Refresca también si no guardó: con "El gasto estimado cambió", la tarjeta tiene que mostrar el número nuevo (H32).
 */
export async function applyMeasuredGoalsAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = measuredGoalsSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  let result: ActionResult = { ok: true };
  try {
    applyMeasuredGoals(getAppDb(), { today: todayAR(), expectedKcal: parsed.data.kcal });
  } catch (err) {
    result = toActionError(err);
  }
  refresh();
  return result;
}
