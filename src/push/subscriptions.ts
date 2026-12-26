import { asc, count, desc, eq, inArray } from "drizzle-orm";
import { inTransaction, type Db } from "@/db/client";
import { pushSubscriptions } from "@/db/schema";
import { isAuthSecret, isP256PublicKey } from "@/push/keys";

/**
 * Los servicios de push de Apple, Google y Mozilla (ADR-0007). El endpoint lo manda el cliente y el worker le hace un
 * POST: sin esta lista, sería un SSRF hacia cualquier URL.
 */
export const PUSH_HOSTS: readonly string[] = ["web.push.apple.com", "fcm.googleapis.com", "updates.push.services.mozilla.com"];
const MAX_ENDPOINT_LENGTH = 1024;
/** Un usuario con pocos equipos: más que esto es basura, y la suscripción más vieja sale. */
export const MAX_SUBSCRIPTIONS = 5;

export type PushSubscriptionInput = { endpoint: string; p256dh: string; auth: string };
export type StoredPushSubscription = typeof pushSubscriptions.$inferSelect;

/**
 * https, sin puerto ni usuario, y de un host de la lista, y en forma canónica (`href === value`). web-push 3.6.7 vuelve a
 * parsear con el `url.parse()` viejo, que no ve el host en `https:/host`, `https:\\host` o con espacios: sin la forma
 * canónica pasarían la validación y el POST iría a localhost. También evita duplicados por mayúsculas.
 */
export function isAllowedPushEndpoint(value: string): boolean {
  if (value.length > MAX_ENDPOINT_LENGTH) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.href === value && url.protocol === "https:" && url.port === "" && url.username === "" && url.password === "" && PUSH_HOSTS.includes(url.hostname);
}

/** Solo el host, para el log: el endpoint completo sirve para mandarle avisos a ese equipo. */
export function pushHost(endpoint: string): string {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return "?";
  }
}

/**
 * Alta, o actualización si el endpoint ya estaba (el mismo iPhone que se vuelve a registrar). Valida todo otra vez: la
 * acción ya lo hizo, pero el dominio no confía. Con más de MAX_SUBSCRIPTIONS, borra las más viejas.
 */
export function savePushSubscription(db: Db, input: PushSubscriptionInput, now: Date = new Date()): StoredPushSubscription {
  if (!isAllowedPushEndpoint(input.endpoint)) throw new Error("Ese servicio de avisos no está permitido");
  if (!isP256PublicKey(input.p256dh) || !isAuthSecret(input.auth)) throw new Error("Las claves de la suscripción no son válidas");
  const at = now.toISOString();
  return inTransaction(db, () => {
    const saved = db
      .insert(pushSubscriptions)
      .values({ endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth, createdAt: at })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { p256dh: input.p256dh, auth: input.auth, createdAt: at } })
      .returning()
      .get();
    const extra = db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .orderBy(desc(pushSubscriptions.createdAt), desc(pushSubscriptions.id))
      .all()
      .slice(MAX_SUBSCRIPTIONS)
      .map((s) => s.id);
    if (extra.length > 0) db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, extra)).run();
    return saved;
  });
}

export function listPushSubscriptions(db: Db): StoredPushSubscription[] {
  return db.select().from(pushSubscriptions).orderBy(asc(pushSubscriptions.id)).all();
}

export function countPushSubscriptions(db: Db): number {
  return db.select({ n: count() }).from(pushSubscriptions).get()?.n ?? 0;
}

export function deletePushSubscription(db: Db, id: number): void {
  db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id)).run();
}
