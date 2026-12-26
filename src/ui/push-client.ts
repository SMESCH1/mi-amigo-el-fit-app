/** Lo que mira PushSetup del navegador. Recibe `window`, o un objeto en los tests: es una función pura. */
export type PushEnvironment = {
  navigator: { serviceWorker?: unknown; standalone?: boolean };
  matchMedia?: (query: string) => { matches: boolean };
  PushManager?: unknown;
  Notification?: { permission: string };
};

/**
 * - install: fuera de la app instalada (Safari, o el navegador de la notebook). iOS da push solo a la PWA instalada.
 * - unsupported: instalada, pero sin Push API (iOS anterior a 16.4).
 * - denied: el permiso se negó; se cambia en los ajustes del iPhone.
 * - ready: se puede activar.
 */
export type PushSupport = "install" | "unsupported" | "denied" | "ready";

export function pushSupport(env: PushEnvironment): PushSupport {
  // navigator.standalone es de iOS; display-mode, del resto. A verificar en el iPhone que alguno dé true instalada.
  const standalone = env.navigator.standalone === true || env.matchMedia?.("(display-mode: standalone)").matches === true;
  if (!standalone) return "install";
  if (!env.navigator.serviceWorker || env.PushManager === undefined || env.Notification === undefined) return "unsupported";
  return env.Notification.permission === "denied" ? "denied" : "ready";
}

/** La clave pública VAPID (base64url) como bytes, para pushManager.subscribe. */
export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/** Si la suscripción del navegador es de esta clave. Con las claves rotadas, la vieja ya no sirve y hay que rehacerla. */
export function sameKey(current: ArrayBuffer | null, publicKey: string): boolean {
  if (!current) return false;
  const a = new Uint8Array(current);
  const b = urlBase64ToUint8Array(publicKey);
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
