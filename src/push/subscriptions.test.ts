import { describe, expect, it } from "vitest";
import { pushSubscriptions } from "@/db/schema";
import {
  countPushSubscriptions, deletePushSubscription, isAllowedPushEndpoint, listPushSubscriptions, MAX_SUBSCRIPTIONS, pushHost,
  savePushSubscription,
} from "@/push/subscriptions";
import { testDb } from "@/test/db";
import { PUSH_ENDPOINT, pushKeys } from "@/test/factories";

describe("isAllowedPushEndpoint", () => {
  it.each([
    "https://web.push.apple.com/QWxndW5h",
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
  ])("acepta %s", (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(true);
  });

  it.each([
    "http://web.push.apple.com/QWxndW5h", // sin TLS
    "https://web.push.apple.com.evil.example/x", // otro host que empieza igual
    "https://evil.example/web.push.apple.com",
    "https://web.push.apple.com:8443/x", // otro puerto
    "https://user:pass@web.push.apple.com/x", // con usuario
    "https://169.254.169.254/latest/meta-data", // la clásica del SSRF
    "https://127.0.0.1/x",
    "https://localhost/x",
    "file:///etc/passwd",
    "no es una URL",
    "https://WEB.PUSH.APPLE.COM/QWxndW5h", // no canónica: duplicaría la fila
    "https:/web.push.apple.com/x", // url.parse() no ve el host
    "https:web.push.apple.com/x",
    "https:\\\\web.push.apple.com/x",
    "https:\t//web.push.apple.com/x",
    " https://web.push.apple.com/x",
    "https://web.push.apple.com:443/x",
    `https://web.push.apple.com/${"a".repeat(1100)}`,
  ])("rechaza %s", (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(false);
  });
});

describe("suscripciones", () => {
  it("guarda una, y el mismo endpoint actualiza las claves en vez de duplicarse", () => {
    const db = testDb();
    const first = savePushSubscription(db, { endpoint: PUSH_ENDPOINT, ...pushKeys() });
    const keys = pushKeys();
    const again = savePushSubscription(db, { endpoint: PUSH_ENDPOINT, ...keys });
    expect(again.id).toBe(first.id);
    expect(listPushSubscriptions(db)).toMatchObject([{ endpoint: PUSH_ENDPOINT, ...keys }]);
    expect(countPushSubscriptions(db)).toBe(1);
  });

  it("el dominio vuelve a validar: endpoint fuera de la lista o claves que no son P-256", () => {
    const db = testDb();
    expect(() => savePushSubscription(db, { endpoint: "https://evil.example/x", ...pushKeys() })).toThrow("Ese servicio de avisos no está permitido");
    expect(() => savePushSubscription(db, { endpoint: PUSH_ENDPOINT, p256dh: "abc", auth: pushKeys().auth })).toThrow(
      "Las claves de la suscripción no son válidas",
    );
    expect(countPushSubscriptions(db)).toBe(0);
  });

  it(`a lo sumo ${MAX_SUBSCRIPTIONS}: al registrar otra, la más vieja sale`, () => {
    const db = testDb();
    for (let i = 0; i <= MAX_SUBSCRIPTIONS; i++) {
      savePushSubscription(db, { endpoint: `${PUSH_ENDPOINT}${i}`, ...pushKeys() }, new Date(Date.UTC(2026, 10, 12, 15, i)));
    }
    expect(listPushSubscriptions(db).map((s) => s.endpoint)).toEqual([1, 2, 3, 4, 5].map((i) => `${PUSH_ENDPOINT}${i}`));
  });

  it("borrar, y el host para el log", () => {
    const db = testDb();
    const saved = savePushSubscription(db, { endpoint: PUSH_ENDPOINT, ...pushKeys() });
    deletePushSubscription(db, saved.id);
    expect(db.select().from(pushSubscriptions).all()).toEqual([]);
    expect(pushHost(PUSH_ENDPOINT)).toBe("web.push.apple.com");
    expect(pushHost("basura")).toBe("?");
  });
});
