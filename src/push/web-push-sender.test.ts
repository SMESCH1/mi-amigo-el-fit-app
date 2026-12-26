import webpush from "web-push";
import { describe, expect, it, vi } from "vitest";
import { createWebPushSender, loadPushConfig, PUSH_TTL_SECONDS } from "@/push/web-push-sender";
import { PUSH_ENDPOINT, pushKeys } from "@/test/factories";

const KEYS = webpush.generateVAPIDKeys();
const HOST = "app.example.ts.net:8443";
const ENV = { VAPID_PUBLIC_KEY: KEYS.publicKey, VAPID_PRIVATE_KEY: KEYS.privateKey, APP_ORIGIN_HOST: HOST };
const MESSAGE = { title: "Agua", body: "Llevás 750 de 2.500 ml.", url: "/", tag: "aviso-agua" };

describe("loadPushConfig", () => {
  it("sin claves, null: los avisos quedan apagados y el worker sigue", () => {
    expect(loadPushConfig({ APP_ORIGIN_HOST: HOST })).toBeNull();
  });

  it("con las dos claves, el subject es la URL de la app (sin email para Apple)", () => {
    expect(loadPushConfig(ENV)).toEqual({ publicKey: KEYS.publicKey, privateKey: KEYS.privateKey, subject: `https://${HOST}` });
  });

  it("una clave mal cargada, un par que no corresponde o un host inválido tiran, sin el valor de la privada", () => {
    const other = webpush.generateVAPIDKeys();
    const cases: Array<[Record<string, string>, string]> = [
      [{ ...ENV, VAPID_PRIVATE_KEY: "corta" }, "VAPID_PRIVATE_KEY inválida o ausente"],
      [{ ...ENV, VAPID_PUBLIC_KEY: "" }, "VAPID_PUBLIC_KEY inválida o ausente"],
      [{ ...ENV, VAPID_PUBLIC_KEY: other.publicKey }, "VAPID_PUBLIC_KEY no corresponde a VAPID_PRIVATE_KEY"],
      [{ ...ENV, APP_ORIGIN_HOST: "" }, "falta APP_ORIGIN_HOST"],
      [{ ...ENV, APP_ORIGIN_HOST: "https://app.example.ts.net" }, "falta APP_ORIGIN_HOST"],
    ];
    for (const [env, message] of cases) {
      let error: unknown = null;
      try {
        loadPushConfig(env);
      } catch (err) {
        error = err;
      }
      expect(String(error)).toContain(message);
      expect(String(error)).not.toContain(KEYS.privateKey);
    }
  });
});

describe("createWebPushSender", () => {
  const config = { publicKey: KEYS.publicKey, privateKey: KEYS.privateKey, subject: `https://${HOST}` };
  const target = { endpoint: PUSH_ENDPOINT, ...pushKeys() };

  it("manda el aviso por web-push, con TTL de una hora y VAPID", async () => {
    const sendNotification = vi.fn<typeof webpush.sendNotification>(async () => ({ statusCode: 201, body: "", headers: {} }));
    expect(await createWebPushSender(config, { sendNotification }).send(target, MESSAGE)).toEqual({ ok: true });
    expect(sendNotification).toHaveBeenCalledWith(
      { endpoint: PUSH_ENDPOINT, keys: { p256dh: target.p256dh, auth: target.auth } },
      JSON.stringify(MESSAGE),
      expect.objectContaining({ TTL: PUSH_TTL_SECONDS, vapidDetails: config, timeout: 10_000 }),
    );
    expect(PUSH_TTL_SECONDS).toBe(3600);
  });

  it.each([
    [404, true],
    [410, true],
    [429, false],
    [500, false],
  ])("una respuesta %i: gone %s", async (status, gone) => {
    const sendNotification = vi.fn<typeof webpush.sendNotification>(async () => {
      throw new webpush.WebPushError("Received unexpected response code", status, {}, "", PUSH_ENDPOINT);
    });
    expect(await createWebPushSender(config, { sendNotification }).send(target, MESSAGE)).toEqual({ ok: false, gone, status, error: "WebPushError" });
  });

  it("un error de red devuelve su código, y el resultado no trae el endpoint", async () => {
    const sendNotification = vi.fn<typeof webpush.sendNotification>(async () => {
      throw Object.assign(new Error(`connect ETIMEDOUT ${PUSH_ENDPOINT}`), { code: "ETIMEDOUT" });
    });
    const result = await createWebPushSender(config, { sendNotification }).send(target, MESSAGE);
    expect(result).toEqual({ ok: false, gone: false, status: null, error: "ETIMEDOUT" });
    expect(JSON.stringify(result)).not.toContain(PUSH_ENDPOINT);
  });

  it("sin código, devuelve el nombre del error", async () => {
    const sendNotification = vi.fn<typeof webpush.sendNotification>(async () => {
      throw new Error(`algo ${PUSH_ENDPOINT}`);
    });
    expect(await createWebPushSender(config, { sendNotification }).send(target, MESSAGE)).toEqual({ ok: false, gone: false, status: null, error: "Error" });
  });

  it("un envío que nunca termina se da por fallido a los 20 s", async () => {
    vi.useFakeTimers();
    try {
      const sendNotification = vi.fn<typeof webpush.sendNotification>(() => new Promise(() => {}));
      const pending = createWebPushSender(config, { sendNotification }).send(target, MESSAGE);
      await vi.advanceTimersByTimeAsync(19_999);
      let settled = false;
      void pending.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toMatchObject({ ok: false, gone: false, status: null });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
