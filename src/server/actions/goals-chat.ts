"use server";

import "server-only";
import { refresh } from "next/cache";
import { todayAR } from "@/lib/dates";
import {
  createGoalsChatTurn, discardGoalsChatTurn, latestGoalsChatProposal, resetGoalsChat, saveGoalsChatProposal,
} from "@/llm/goals-chat";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { formValues, goalsChatMessageSchema, goalsSchema, idSchema } from "@/server/schemas";

/**
 * Un mensaje al asistente de metas (plan 8): crea el turno y la pantalla muestra "Claude está pensando…" hasta que
 * responde el worker. El estado, los intentos y el día los pone el servidor.
 */
export async function sendGoalsChatAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = goalsChatMessageSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    createGoalsChatTurn(getAppDb(), { text: parsed.data.texto });
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** "Borrar" el último mensaje, si falló o quedó esperando. En dos pasos (ConfirmDelete), como "Descartar" un texto en Hoy. */
export async function discardGoalsChatTurnAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    if (!discardGoalsChatTurn(getAppDb(), parsed.data.id)) return { ok: false, error: "Ese mensaje ya no está para borrar" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** "Empezar de nuevo", en dos pasos (ConfirmDelete): borra la charla entera. Sin campos. */
export async function resetGoalsChatAction(): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  try {
    if (resetGoalsChat(getAppDb()) === "running") return { ok: false, error: "Claude está respondiendo: esperá a que termine" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/**
 * "Guardar estas metas" (decisión 10): la última propuesta de la charla pasa por la misma validación que el formulario
 * de Metas (goalsSchema) y por checkProposal con los datos de hoy, y queda vigente desde hoy. Del formulario sale solo
 * el id del turno: los valores salen del job.
 */
export async function saveGoalsChatProposalAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    const db = getAppDb();
    const latest = latestGoalsChatProposal(db);
    if (!latest || latest.jobId !== parsed.data.id) return { ok: false, error: "Esa propuesta ya no está: guardá la última de la charla" };
    const { kcal, proteinG, carbsG, fatG, waterMl } = latest.proposal;
    const asForm = goalsSchema.safeParse({
      kcal: String(kcal),
      proteinG: String(proteinG),
      carbsG: String(carbsG),
      fatG: String(fatG),
      waterMl: String(waterMl),
    });
    if (!asForm.success) return invalidInput(asForm.error);
    saveGoalsChatProposal(db, { jobId: parsed.data.id, today: todayAR() });
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}
