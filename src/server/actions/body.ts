"use server";

import "server-only";
import { refresh } from "next/cache";
import { deleteMeasurement, deleteWeight, logMeasurement, logWeight } from "@/body/service";
import { todayAR } from "@/lib/dates";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { formValues, idSchema, measurementSchema, weightDateSchema, weightSchema } from "@/server/schemas";

const FUTURE_DATE = "La fecha no puede ser posterior a hoy";

/** Un peso o una medida del futuro es un error de tipeo en la fecha. */
function futureDate(fecha: string): ActionResult | null {
  return fecha > todayAR() ? { ok: false, error: FUTURE_DATE, fieldErrors: { fecha: FUTURE_DATE } } : null;
}

/** Peso de un día. Si ya había uno ese día, queda el nuevo. */
export async function logWeightAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = weightSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { fecha, kg } = parsed.data;
  const future = futureDate(fecha);
  if (future) return future;
  try {
    logWeight(getAppDb(), fecha, kg);
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

export async function deleteWeightAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = weightDateSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    if (!deleteWeight(getAppDb(), parsed.data.fecha)) return { ok: false, error: "Ese peso ya no existe" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

export async function logMeasurementAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = measurementSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { fecha, type, value } = parsed.data;
  const future = futureDate(fecha);
  if (future) return future;
  try {
    logMeasurement(getAppDb(), { date: fecha, type, value });
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

export async function deleteMeasurementAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    if (!deleteMeasurement(getAppDb(), parsed.data.id)) return { ok: false, error: "Esa medida ya no existe" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}
