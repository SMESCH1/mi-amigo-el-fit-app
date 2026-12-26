import { createECDH } from "node:crypto";
import webpush from "web-push";
import { base64UrlBytes, isP256PublicKey, isVapidPrivateKey } from "@/push/keys";
import type { PushMessage, PushResult, PushSender, PushTarget } from "@/push/send";

/** Una hora: un aviso del almuerzo que llega a las 17 ya no sirve (ADR-0007). */
export const PUSH_TTL_SECONDS = 60 * 60;
/** Timeout del socket: un servicio de push lento no traba el ciclo del worker. */
const SOCKET_TIMEOUT_MS = 10_000;
/** Tope total del envío: un servidor que gotea bytes no frena el timeout del socket y trabaría el ciclo. */
const TOTAL_TIMEOUT_MS = 20_000;
/** host[:puerto], igual que el chequeo de next.config.ts. */
const HOST = /^[a-z0-9.-]+(:\d{1,5})?$/i;

export type PushConfig = { publicKey: string; privateKey: string; subject: string };
type Env = Record<string, string | undefined>;

/**
 * Las claves VAPID del worker. Sin ninguna de las dos, null: los avisos quedan apagados y el resto anda.
 * Con una mal cargada, tira: es un error de instalación y tiene que verse. Los errores nombran la variable, nunca el valor.
 * El subject es la URL de la app (https://APP_ORIGIN_HOST): así no viaja un email a Apple.
 */
export function loadPushConfig(env: Env = process.env): PushConfig | null {
  // web-push 3.6.7 pide base64url sin "=" al final ("Vapid public key must be a URL safe Base 64 (without "=")").
  const publicKey = env.VAPID_PUBLIC_KEY?.trim().replace(/=+$/, "") ?? "";
  const privateKey = env.VAPID_PRIVATE_KEY?.trim().replace(/=+$/, "") ?? "";
  if (!publicKey && !privateKey) return null;
  if (!isP256PublicKey(publicKey)) throw new Error("VAPID_PUBLIC_KEY inválida o ausente");
  if (!isVapidPrivateKey(privateKey)) throw new Error("VAPID_PRIVATE_KEY inválida o ausente");
  let derived: string;
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(base64UrlBytes(privateKey) as Buffer);
    derived = ecdh.getPublicKey("base64url");
  } catch {
    throw new Error("VAPID_PRIVATE_KEY inválida o ausente");
  }
  if (derived !== publicKey) throw new Error("VAPID_PUBLIC_KEY no corresponde a VAPID_PRIVATE_KEY");
  const host = env.APP_ORIGIN_HOST?.trim() ?? "";
  if (!HOST.test(host)) throw new Error("falta APP_ORIGIN_HOST (o es inválido): es el subject de VAPID");
  return { publicKey, privateKey, subject: `https://${host}` };
}

type WebPushLib = Pick<typeof webpush, "sendNotification">;

/** Manda con web-push 3.6.7. `lib` se reemplaza en los tests: ninguno manda un push de verdad. */
export function createWebPushSender(config: PushConfig, lib: WebPushLib = webpush): PushSender {
  const vapidDetails = { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey };
  return {
    async send(target: PushTarget, message: PushMessage): Promise<PushResult> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Object.assign(new Error("deadline"), { code: "ETOTALTIMEOUT" })), TOTAL_TIMEOUT_MS);
        });
        await Promise.race([
          lib.sendNotification(
            { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
            JSON.stringify(message),
            { vapidDetails, TTL: PUSH_TTL_SECONDS, timeout: SOCKET_TIMEOUT_MS },
          ),
          deadline,
        ]);
        return { ok: true };
      } catch (err) {
        const code = (err as { statusCode?: unknown } | null)?.statusCode;
        const status = typeof code === "number" ? code : null;
        // Solo un código o el nombre: el mensaje de web-push y el de la red traen el endpoint.
        const netCode = (err as { code?: unknown } | null)?.code;
        const error = typeof netCode === "string" ? netCode : err instanceof Error ? err.name : "error";
        return { ok: false, gone: status === 404 || status === 410, status, error };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
