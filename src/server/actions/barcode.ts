"use server";

import "server-only";
import { redirect, RedirectType } from "next/navigation";
import { resolveBarcode } from "@/foods/resolve-barcode";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { formValues, resolveBarcodeSchema } from "@/server/schemas";
import { agregarFoodHref, nuevoAlimentoHref } from "@/ui/params";

/**
 * Un código leído, fotografiado o tipeado (spec 6.4). Va a los gramos si el alimento se resuelve, o al alta
 * de alimento propio con el código asociado. Es una acción y no una página: crea alimentos y consulta OFF.
 */
export async function resolveBarcodeAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = resolveBarcodeSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  const { fecha, comida, codigo } = parsed.data;
  let target: string;
  try {
    const result = await resolveBarcode(getAppDb(), codigo);
    target =
      result.kind === "food"
        ? agregarFoodHref(result.foodId, fecha, comida)
        : nuevoAlimentoHref({ codigo, fecha, comida, sinConexion: result.offline });
  } catch (err) {
    return toActionError(err);
  }
  redirect(target, RedirectType.push);
}
