"use server";

import "server-only";
import { refresh } from "next/cache";
import { latestWeight, logWeight } from "@/body/service";
import { inTransaction } from "@/db/client";
import { todayAR } from "@/lib/dates";
import { saveGoals, saveProfile } from "@/profile/service";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { formValues, goalsSchema, profileSchema } from "@/server/schemas";
import { getMetasView, goalsSourceFor } from "@/ui/view-models/metas";

const MISSING_WEIGHT = "Falta el peso: cargalo acá o en Progreso";

/**
 * Perfil y, si vino, el peso de hoy, en una sola transacción: si uno falla, no queda ninguno.
 * Sin peso nuevo vale el último registrado, y no se suma un punto al historial de Progreso.
 */
export async function saveProfileAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = profileSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { weightKg, ...profile } = parsed.data;
  try {
    const db = getAppDb();
    const today = todayAR();
    if (weightKg === undefined && !latestWeight(db, today)) {
      return { ok: false, error: MISSING_WEIGHT, fieldErrors: { weightKg: MISSING_WEIGHT } };
    }
    inTransaction(db, () => {
      saveProfile(db, profile, today);
      if (weightKg !== undefined) logWeight(db, today, weightKg);
    });
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** Metas vigentes desde hoy. El origen lo decide el servidor comparando con la sugerencia. */
export async function saveGoalsAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = goalsSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    const db = getAppDb();
    const today = todayAR();
    const { suggestion } = getMetasView(db, today);
    saveGoals(db, { ...parsed.data, effectiveFrom: today, source: goalsSourceFor(parsed.data, suggestion) });
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}
