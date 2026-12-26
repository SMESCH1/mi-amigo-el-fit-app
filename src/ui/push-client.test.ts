import { describe, expect, it } from "vitest";
import { pushSupport, sameKey, urlBase64ToUint8Array, type PushEnvironment } from "@/ui/push-client";

function env(o: { standalone?: boolean; displayMode?: boolean; permission?: string; apis?: boolean }): PushEnvironment {
  const apis = o.apis ?? true;
  return {
    navigator: { standalone: o.standalone, serviceWorker: apis ? {} : undefined },
    matchMedia: () => ({ matches: o.displayMode ?? false }),
    PushManager: apis ? class {} : undefined,
    Notification: apis ? { permission: o.permission ?? "default" } : undefined,
  };
}

describe("pushSupport", () => {
  it("fuera de la app instalada pide instalarla, tenga o no Push API", () => {
    expect(pushSupport(env({}))).toBe("install");
    expect(pushSupport(env({ apis: false }))).toBe("install");
  });

  it("instalada: lista, bloqueada, o sin Push API (iOS anterior a 16.4)", () => {
    expect(pushSupport(env({ displayMode: true }))).toBe("ready");
    expect(pushSupport(env({ standalone: true }))).toBe("ready");
    expect(pushSupport(env({ standalone: true, permission: "denied" }))).toBe("denied");
    expect(pushSupport(env({ standalone: true, apis: false }))).toBe("unsupported");
  });
});

describe("claves en el navegador", () => {
  it("urlBase64ToUint8Array da los mismos bytes que Buffer", () => {
    const key = Buffer.from(Array.from({ length: 65 }, (_, i) => (i * 37) % 256)).toString("base64url");
    expect([...urlBase64ToUint8Array(key)]).toEqual([...Buffer.from(key, "base64url")]);
  });

  it("sameKey compara la clave de una suscripción con la de la app", () => {
    const key = Buffer.alloc(65, 4).toString("base64url");
    expect(sameKey(new Uint8Array(Buffer.alloc(65, 4)).buffer, key)).toBe(true);
    expect(sameKey(new Uint8Array(Buffer.alloc(65, 5)).buffer, key)).toBe(false);
    expect(sameKey(null, key)).toBe(false);
  });
});
