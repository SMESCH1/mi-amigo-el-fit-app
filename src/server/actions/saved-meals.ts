"use server";

import "server-only";
import { refresh } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { applySavedMeal, deleteSavedMeal, getSavedMeal, renameSavedMeal, saveMealFromDay } from "@/diary/saved-meals";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { applySavedMealSchema, formValues, idSchema, renameSavedMealSchema, saveMealSchema } from "@/server/schemas";
import { COMIDAS_HREF, hoyHref } from "@/ui/params";

export async function saveMealAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = saveMealSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { fecha, comida, name } = parsed.data;
  try {
    saveMealFromDay(getAppDb(), { name, date: fecha, meal: comida });
  } catch (err) {
    return toActionError(err);
  }
  redirect(hoyHref(fecha), RedirectType.replace);
}

export async function applySavedMealAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = applySavedMealSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { fecha, comida, savedMealId } = parsed.data;
  try {
    applySavedMeal(getAppDb(), { savedMealId, date: fecha, meal: comida });
  } catch (err) {
    return toActionError(err);
  }
  redirect(hoyHref(fecha), RedirectType.replace);
}

export async function renameSavedMealAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = renameSavedMealSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    renameSavedMeal(getAppDb(), parsed.data.id, parsed.data.name);
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** Lo que ya se cargó en el diario con esta comida no cambia: las entradas son copias. */
export async function deleteSavedMealAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    const db = getAppDb();
    if (!getSavedMeal(db, parsed.data.id)) return { ok: false, error: "Esa comida guardada ya no existe" };
    deleteSavedMeal(db, parsed.data.id);
  } catch (err) {
    return toActionError(err);
  }
  redirect(COMIDAS_HREF, RedirectType.replace);
}
