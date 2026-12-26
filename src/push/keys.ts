import { createECDH } from "node:crypto";

const MAX_KEY_LENGTH = 200;

/** Los bytes de un texto en base64url (sin relleno, o con "=" al final), o null si no lo es. */
export function base64UrlBytes(value: string): Buffer | null {
  // Largo antes que cualquier regex: un texto enorme de "=" no tiene que llegar a ninguna.
  if (value.length > MAX_KEY_LENGTH + 2) return null;
  const match = /^([A-Za-z0-9_-]{1,200})={0,2}$/.exec(value);
  if (!match) return null;
  return Buffer.from(match[1], "base64url");
}

/**
 * Un punto P-256 sin comprimir: 65 bytes que empiezan con 0x04 y están sobre la curva. Lo son la clave pública VAPID
 * y la `p256dh` de una suscripción. Sin mirar la curva, una clave basura haría fallar cada envío para siempre.
 */
export function isP256PublicKey(value: string): boolean {
  const bytes = base64UrlBytes(value);
  if (!bytes || bytes.length !== 65 || bytes[0] !== 0x04) return false;
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.generateKeys();
    ecdh.computeSecret(bytes); // tira si el punto no está sobre la curva
    return true;
  } catch {
    return false;
  }
}

/** El secreto `auth` de una suscripción: 16 bytes. */
export function isAuthSecret(value: string): boolean {
  return base64UrlBytes(value)?.length === 16;
}

/** La clave privada VAPID: 32 bytes. */
export function isVapidPrivateKey(value: string): boolean {
  return base64UrlBytes(value)?.length === 32;
}

/** La clave pública con la que Ajustes suscribe el iPhone, o null si falta o no vale: los avisos no están configurados. */
export function vapidPublicKeyFromEnv(env: Record<string, string | undefined> = process.env): string | null {
  const key = env.VAPID_PUBLIC_KEY?.trim();
  return key && isP256PublicKey(key) ? key : null;
}
