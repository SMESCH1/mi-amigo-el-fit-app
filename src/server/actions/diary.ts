"use server";

import "server-only";
import { redirect, RedirectType } from "next/navigation";
import { addEntry, confirmEntry, copyMeal, deleteEntry, getEntry, updateEntryGrams } from "@/diary/entries";
import { addDays } from "@/lib/dates";
import { changeEntryFoodLearning } from "@/llm/corrections";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { addEntrySchema, changeEntryFoodSchema, copyMealSchema, entryGramsSchema, formValues, idSchema } from "@/server/schemas";
import { MEAL_LABELS } from "@/ui/labels";
import { entradaAprendidoHref, hoyHref } from "@/ui/params";

/** Carga un alimento en una comida. El estado siempre es "ok": nunca se toma del formulario. */
export async function addEntryAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = addEntrySchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { fecha, comida, foodId, grams } = parsed.data;
  try {
    addEntry(getAppDb(), { date: fecha, meal: comida, foodId, grams });
  } catch (err) {
    return toActionError(err);
  }
  redirect(hoyHref(fecha), RedirectType.replace);
}

export async function updateEntryGramsAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = entryGramsSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  let date: string;
  try {
    date = updateEntryGrams(getAppDb(), parsed.data.id, parsed.data.grams).date;
  } catch (err) {
    return toActionError(err);
  }
  redirect(hoyHref(date), RedirectType.replace);
}

export async function confirmEntryAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  let date: string;
  try {
    date = confirmEntry(getAppDb(), parsed.data.id).date;
  } catch (err) {
    return toActionError(err);
  }
  redirect(hoyHref(date), RedirectType.replace);
}

export async function deleteEntryAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  let date: string;
  try {
    const db = getAppDb();
    const entry = getEntry(db, parsed.data.id);
    if (!entry) return { ok: false, error: "Esa entrada ya no existe" };
    deleteEntry(db, entry.id);
    date = entry.date;
  } catch (err) {
    return toActionError(err);
  }
  redirect(hoyHref(date), RedirectType.replace);
}

/** "Copiar de ayer": la misma comida del día anterior a `fecha` (spec, sección 6.5). */
export async function copyMealAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = copyMealSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { fecha, comida } = parsed.data;
  try {
    const copied = copyMeal(getAppDb(), { fromDate: addDays(fecha, -1), toDate: fecha, meal: comida });
    if (copied.length === 0) return { ok: false, error: `No hay nada en ${MEAL_LABELS[comida].toLowerCase()} de ayer` };
  } catch (err) {
    return toActionError(err);
  }
  redirect(hoyHref(fecha), RedirectType.replace);
}

/**
 * Reemplaza el alimento de una entrada (spec 8.2). Queda en "ok": lo eligió el usuario. Si estaba sin revisar y salió de
 * un texto libre, el nombre que buscó Claude queda como otro nombre del alimento elegido (plan 9). En ese caso vuelve al
 * detalle, que dice qué aprendió y deja deshacerlo (H13); si no, a Hoy.
 */
export async function changeEntryFoodAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = changeEntryFoodSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { id, foodId, grams } = parsed.data;
  let target: string;
  try {
    const { entry, alias } = changeEntryFoodLearning(getAppDb(), id, foodId, { grams });
    target = alias === null ? hoyHref(entry.date) : entradaAprendidoHref(entry.id);
  } catch (err) {
    return toActionError(err);
  }
  redirect(target, RedirectType.replace);
}
