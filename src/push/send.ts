import type { Db } from "@/db/client";
import { deletePushSubscription, isAllowedPushEndpoint, listPushSubscriptions, pushHost } from "@/push/subscriptions";

/** Lo que muestra el aviso. `url` es una ruta de la app: sw.js descarta cualquier otra. */
export type PushMessage = { title: string; body: string; url: string; tag: string };
export type PushTarget = { endpoint: string; p256dh: string; auth: string };
/** gone: el servicio dice que la suscripción ya no existe (404 o 410) y hay que borrarla. */
export type PushResult = { ok: true } | { ok: false; gone: boolean; status: number | null; error: string };

/** El envío, separado de web-push para probarlo sin red (ADR-0007). No debería tirar: si tira, cuenta como fallo. */
export interface PushSender {
  send(target: PushTarget, message: PushMessage): Promise<PushResult>;
}

export type SendSummary = { sent: number; removed: number; failed: number };

/** Manda el aviso a cada equipo registrado. Borra las suscripciones vencidas. En el log va el host, nunca el endpoint. */
export async function sendToAll(db: Db, sender: PushSender, message: PushMessage, log: (message: string) => void): Promise<SendSummary> {
  const summary: SendSummary = { sent: 0, removed: 0, failed: 0 };
  for (const subscription of listPushSubscriptions(db)) {
    const host = pushHost(subscription.endpoint);
    // La lista se vuelve a mirar acá: una fila que no pasó por savePushSubscription no recibe un POST.
    if (!isAllowedPushEndpoint(subscription.endpoint)) {
      deletePushSubscription(db, subscription.id);
      summary.removed++;
      log(`suscripción ${subscription.id}: endpoint fuera de la lista (${host}), borrada`);
      continue;
    }
    let result: PushResult;
    try {
      result = await sender.send(subscription, message);
    } catch (err) {
      result = { ok: false, gone: false, status: null, error: err instanceof Error ? err.name : "error" };
    }
    if (result.ok) {
      summary.sent++;
    } else if (result.gone) {
      deletePushSubscription(db, subscription.id);
      summary.removed++;
      log(`suscripción ${subscription.id} (${host}): ya no existe (${result.status}), borrada`);
    } else {
      summary.failed++;
      log(`aviso a ${host}: falló (${result.status ?? result.error})`);
    }
  }
  return summary;
}
