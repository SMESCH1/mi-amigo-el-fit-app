"use server";

import "server-only";
import { refresh } from "next/cache";
import { requestTestPush, setReminderEnabled } from "@/push/reminders";
import { savePushSubscription } from "@/push/subscriptions";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FORBIDDEN_RESULT, invalidInput, toActionError, type ActionResult } from "@/server/errors";
import { formValues, pushSubscriptionSchema, reminderSchema } from "@/server/schemas";

/** "Activar avisos en este iPhone" (ADR-0007): guarda la suscripción del navegador. Todo se valida acá y en el dominio. */
export async function savePushSubscriptionAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = pushSubscriptionSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    savePushSubscription(getAppDb(), parsed.data);
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/**
 * Ajustes, al abrirse con una suscripción de esta clave en el navegador: la vuelve a guardar, porque el servidor pudo
 * perderla (un backup restaurado, el tope de MAX_SUBSCRIPTIONS o un 410 que la borró). El mismo upsert idempotente por
 * endpoint que al activar. Sin refresh(): corre sola al montar la pantalla, y PushSetup decide con lo que devuelve.
 */
export async function syncPushSubscriptionAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = pushSubscriptionSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    savePushSubscription(getAppDb(), parsed.data);
  } catch (err) {
    return toActionError(err);
  }
  return { ok: true };
}

/** Un interruptor de Ajustes > Avisos. */
export async function setReminderAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  const parsed = reminderSchema.safeParse(formValues(formData));
  if (!parsed.success) return invalidInput(parsed.error);
  try {
    setReminderEnabled(getAppDb(), parsed.data.aviso, parsed.data.activo);
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}

/** "Mandar un aviso de prueba": deja el pedido y lo manda el worker, que es el que tiene la clave privada. Sin campos. */
export async function requestTestPushAction(): Promise<ActionResult> {
  if (!(await getUser())) return FORBIDDEN_RESULT;
  try {
    requestTestPush(getAppDb());
  } catch (err) {
    return toActionError(err);
  }
  refresh();
  return { ok: true };
}
