"use server";

import "server-only";
import { redirect, RedirectType } from "next/navigation";
import { LABEL_MAX_BYTES } from "@/lib/label-limits";
import { checkLabelPhoto, defaultLabelsDir } from "@/llm/label-images";
import { createLabelJob } from "@/llm/label-job";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { formValues, labelPhotoSchema } from "@/server/schemas";
import { nuevoAlimentoHref } from "@/ui/params";

const NO_PHOTO = "Falta la foto";
const TOO_BIG = "La foto pesa demasiado. Probá de nuevo.";

const photoError = (error: string): ActionResult => ({ ok: false, error, fieldErrors: { foto: error } });

/**
 * Foto de la etiqueta (plan 7): guarda la foto al lado de la base, crea el job label y vuelve al alta con ?etiqueta=,
 * donde se ve "Leyendo la etiqueta…". El nombre del archivo sale del id del job, nunca del formulario. Lo que lea
 * Claude solo precarga el alta: el alimento lo crea el usuario con createFoodAction.
 */
export async function readLabelAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = labelPhotoSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const photo = formData.get("foto");
  if (!(photo instanceof Blob)) return photoError(NO_PHOTO);
  // Antes de leerla a memoria. El tope de 1 MB de las acciones corta antes, pero esto no depende de él.
  if (photo.size > LABEL_MAX_BYTES) return photoError(TOO_BIG);
  const image = new Uint8Array(await photo.arrayBuffer());
  const problem = checkLabelPhoto(image);
  if (problem) return photoError(problem);
  const { codigo, fecha, comida } = parsed.data;
  let jobId: number;
  try {
    const context = { codigo: codigo ?? null, fecha: fecha ?? null, comida: comida ?? null };
    jobId = createLabelJob(getAppDb(), defaultLabelsDir(), { image, context }).id;
  } catch (err) {
    return toActionError(err);
  }
  // replace: el atrás del navegador no vuelve al alta de antes de la foto.
  redirect(nuevoAlimentoHref({ etiqueta: jobId }), RedirectType.replace);
}
