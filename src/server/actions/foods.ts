"use server";

import "server-only";
import { refresh } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { inTransaction } from "@/db/client";
import { deleteOwnFood, requireOwnFood } from "@/foods/own";
import { addAlias, addServing, createFood, deleteAlias, deleteServing, findBySourceRef, updateFood, verifyFood } from "@/foods/repo";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import {
  aliasSchema, createFoodSchema, deleteServingSchema, formValues, idSchema, servingSchema, updateFoodSchema,
} from "@/server/schemas";
import { agregarFoodHref, ALIMENTOS_HREF, alimentoHref } from "@/ui/params";

const DUPLICATE_BARCODE = "Ya tenés un alimento con ese código";

/**
 * Alta desde la etiqueta. El origen lo pone el servidor: source, verified y kcalComputed nunca salen del
 * formulario (allowlist). Desde el escáner llega el código (va a sourceRef, ya validado) y la comida a la
 * que volver; si no, va a la página del alimento, para sumarle porciones.
 */
export async function createFoodAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = createFoodSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { name, brand, kcal, proteinG, carbsG, fatG, defaultServingG, codigo, fecha, comida } = parsed.data;
  let id: number;
  try {
    const db = getAppDb();
    if (codigo && findBySourceRef(db, "custom", codigo)) {
      return { ok: false, error: DUPLICATE_BARCODE, fieldErrors: { codigo: DUPLICATE_BARCODE } };
    }
    id = createFood(db, { name, brand, kcal, proteinG, carbsG, fatG, defaultServingG, source: "custom", sourceRef: codigo ?? null }).id;
  } catch (err) {
    return toActionError(err);
  }
  redirect(fecha && comida ? agregarFoodHref(id, fecha, comida) : alimentoHref(id), RedirectType.replace);
}

/** Solo alimentos propios. Guardar uno estimado por Claude lo deja verificado: lo revisó el usuario. */
export async function updateFoodAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = updateFoodSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { id, name, brand, kcal, proteinG, carbsG, fatG, defaultServingG } = parsed.data;
  try {
    const db = getAppDb();
    inTransaction(db, () => {
      const food = requireOwnFood(db, id);
      updateFood(db, id, { name, brand, kcal, proteinG, carbsG, fatG, defaultServingG });
      if (!food.verified) verifyFood(db, id);
    });
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** Solo si no está en el diario ni en una comida guardada: el error dice dónde está. */
export async function deleteFoodAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    deleteOwnFood(getAppDb(), parsed.data.id);
  } catch (err) {
    return toActionError(err);
  }
  redirect(ALIMENTOS_HREF, RedirectType.replace);
}

export async function addServingAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = servingSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { foodId, label, grams } = parsed.data;
  try {
    const db = getAppDb();
    requireOwnFood(db, foodId);
    addServing(db, foodId, label, grams);
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

export async function deleteServingAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = deleteServingSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { foodId, servingId } = parsed.data;
  try {
    const db = getAppDb();
    requireOwnFood(db, foodId);
    if (!deleteServing(db, foodId, servingId)) return { ok: false, error: "Esa porción ya no existe" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** Otro nombre para encontrarlo en la búsqueda ("yogurt" para "Yogur"). */
export async function addAliasAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = aliasSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { foodId, alias } = parsed.data;
  try {
    const db = getAppDb();
    requireOwnFood(db, foodId);
    if (!addAlias(db, foodId, alias)) return { ok: false, error: "Ya tiene ese nombre" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

export async function deleteAliasAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = aliasSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { foodId, alias } = parsed.data;
  try {
    const db = getAppDb();
    requireOwnFood(db, foodId);
    if (!deleteAlias(db, foodId, alias)) return { ok: false, error: "Ese nombre ya no existe" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/**
 * Borra un nombre aprendido de las correcciones (plan 9, H13), de cualquier alimento: también de ARGENFOODS u Open Food
 * Facts. Sin requireOwnFood: el otro nombre es un dato de la app, no de la tabla, y la importación no lo pisa. Solo
 * borra: agregar sigue siendo solo de los propios. Lo usan "Deshacer" en el detalle de una entrada y Ajustes > Nombres
 * aprendidos.
 */
export async function deleteLearnedAliasAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = aliasSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { foodId, alias } = parsed.data;
  try {
    if (!deleteAlias(getAppDb(), foodId, alias)) return { ok: false, error: "Ese nombre ya no existe" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}
