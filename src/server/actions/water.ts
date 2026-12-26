"use server";

import "server-only";
import { refresh } from "next/cache";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { addWaterSchema, formValues, idSchema } from "@/server/schemas";
import { addWater, deleteWater } from "@/water/service";

export async function addWaterAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = addWaterSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    addWater(getAppDb(), parsed.data.fecha, parsed.data.ml);
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** "Deshacer": borra el registro de agua que la pantalla mostró como el último del día. */
export async function undoWaterAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    if (!deleteWater(getAppDb(), parsed.data.id)) return { ok: false, error: "Ese registro de agua ya no existe." };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}
