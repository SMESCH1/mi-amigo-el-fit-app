import { createECDH } from "node:crypto";
import { describe, expect, it } from "vitest";
import { base64UrlBytes, isAuthSecret, isP256PublicKey, isVapidPrivateKey, vapidPublicKeyFromEnv } from "@/push/keys";

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
const PUBLIC = ecdh.getPublicKey("base64url");

describe("claves", () => {
  it("base64url: con o sin relleno; nada de +, / ni vacíos", () => {
    expect(base64UrlBytes("AQID")).toEqual(Buffer.from([1, 2, 3]));
    expect(base64UrlBytes("AQI=")).toEqual(Buffer.from([1, 2]));
    expect(base64UrlBytes("a+b/")).toBeNull();
    expect(base64UrlBytes("")).toBeNull();
    expect(base64UrlBytes("A".repeat(201))).toBeNull();
  });

  it("40.000 '=' seguidos de una 'x' se rechazan rápido (sin backtracking cuadrático)", () => {
    const hostile = `${"=".repeat(40_000)}x`;
    const start = performance.now();
    expect(base64UrlBytes(hostile)).toBeNull();
    expect(isP256PublicKey(hostile)).toBe(false);
    expect(performance.now() - start).toBeLessThan(50);
  });

  it("un punto P-256 de verdad vale; uno del largo justo pero fuera de la curva, o comprimido, no", () => {
    expect(isP256PublicKey(PUBLIC)).toBe(true);
    expect(isP256PublicKey(Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString("base64url"))).toBe(false);
    expect(isP256PublicKey(ecdh.getPublicKey("base64url", "compressed"))).toBe(false);
    expect(isP256PublicKey("no-es-una-clave")).toBe(false);
  });

  it("auth de 16 bytes y privada de 32", () => {
    expect(isAuthSecret(Buffer.alloc(16, 1).toString("base64url"))).toBe(true);
    expect(isAuthSecret(Buffer.alloc(15, 1).toString("base64url"))).toBe(false);
    expect(isVapidPrivateKey(Buffer.alloc(32, 1).toString("base64url"))).toBe(true);
    expect(isVapidPrivateKey(PUBLIC)).toBe(false);
  });

  it("la clave pública de la app sale del entorno, o null si falta o no vale", () => {
    expect(vapidPublicKeyFromEnv({ VAPID_PUBLIC_KEY: ` ${PUBLIC} ` })).toBe(PUBLIC);
    expect(vapidPublicKeyFromEnv({})).toBeNull();
    expect(vapidPublicKeyFromEnv({ VAPID_PUBLIC_KEY: "no-es-una-clave" })).toBeNull();
  });
});
