"use server";

import "server-only";
import { refresh } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { discardJob, retryJob } from "@/llm/jobs";
import { defaultLabelsDir, removeLabelImage } from "@/llm/label-images";
import { submitFreeText } from "@/llm/shortcuts";
import { applySuggestion, createSuggestJob, discardSuggestion } from "@/llm/suggest";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { applySuggestionSchema, formValues, idSchema, parseTextSchema, suggestRequestSchema } from "@/server/schemas";
import { hoyHref } from "@/ui/params";

/**
 * Texto libre (spec 6.1): un atajo se carga al instante, sin Claude (plan 9); si no, crea el job y vuelve a Hoy, donde se
 * ve "procesando…". El estado de las entradas y del job lo pone el servidor.
 */
export async function createParseJobAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = parseTextSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { fecha, comida, texto } = parsed.data;
  try {
    submitFreeText(getAppDb(), { text: texto, date: fecha, meal: comida });
  } catch (err) {
    return toActionError(err);
  }
  redirect(hoyHref(fecha), RedirectType.replace);
}

export async function retryJobAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    // Sirve para textos, sugerencias y resúmenes: el mensaje no nombra ninguno.
    if (!retryJob(getAppDb(), parsed.data.id)) return { ok: false, error: "Eso ya no está para reintentar" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

export async function discardJobAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    // Solo textos y etiquetas: la acción de Hoy nunca borra un resumen semanal ni una sugerencia (plan 6).
    if (!discardJob(getAppDb(), parsed.data.id, new Date(), ["parse_text", "label"])) return { ok: false, error: "Ese texto ya no está para descartar" };
    // Si era una etiqueta (plan 7), su foto se va con el job. Un texto no tiene foto: no hace nada.
    removeLabelImage(defaultLabelsDir(), parsed.data.id);
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** "¿Qué como?" (plan 6): crea la sugerencia. Hoy muestra "Buscando opciones…" y se refresca sola. */
export async function createSuggestJobAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = suggestRequestSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    createSuggestJob(getAppDb(), { date: parsed.data.fecha });
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** "Cargar" una opción: las entradas van en "ok" a la comida de la sugerencia. */
export async function applySuggestionAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = applySuggestionSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    applySuggestion(getAppDb(), { jobId: parsed.data.id, option: parsed.data.opcion });
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** "Descartar" las opciones. Va en un toque: borra opciones generadas, no datos del usuario. */
export async function discardSuggestionAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = idSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    const outcome = discardSuggestion(getAppDb(), parsed.data.id);
    if (outcome === "running") return { ok: false, error: "Claude ya está armando las opciones: esperá a que terminen" };
    if (outcome === "missing") return { ok: false, error: "Esas opciones ya no están" };
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}
