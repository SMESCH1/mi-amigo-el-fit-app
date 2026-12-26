import { beforeEach, describe, expect, it, vi } from "vitest";
import { appSettings, pushSubscriptions } from "@/db/schema";
import { getReminderSettings, TEST_PUSH_KEY } from "@/push/reminders";
import { requestTestPushAction, savePushSubscriptionAction, setReminderAction, syncPushSubscriptionAction } from "@/server/actions/push";
import { PUSH_ENDPOINT, pushKeys } from "@/test/factories";
import { form, refreshMock, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;

beforeEach(() => {
  resetNextMocks();
});

describe("savePushSubscriptionAction", () => {
  it("guarda la suscripción de este equipo y refresca", async () => {
    const db = resetNextMocks();
    const keys = pushKeys();
    expect(await savePushSubscriptionAction(IDLE, form({ endpoint: PUSH_ENDPOINT, ...keys }))).toEqual({ ok: true });
    expect(db.select().from(pushSubscriptions).all()).toMatchObject([{ endpoint: PUSH_ENDPOINT, ...keys }]);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("no guarda un endpoint fuera de la lista: el worker le haría un POST (SSRF)", async () => {
    const db = resetNextMocks();
    for (const endpoint of [
      "http://web.push.apple.com/x",
      "https://web.push.apple.com.evil.example/x",
      "https://127.0.0.1/x",
      "https://web.push.apple.com:8443/x",
    ]) {
      expect(await savePushSubscriptionAction(IDLE, form({ endpoint, ...pushKeys() }))).toMatchObject({
        ok: false,
        error: "Ese servicio de avisos no está permitido",
      });
    }
    expect(db.select().from(pushSubscriptions).all()).toEqual([]);
  });
});

describe("syncPushSubscriptionAction", () => {
  it("vuelve a guardar la suscripción que el servidor perdió, sin refrescar", async () => {
    const db = resetNextMocks();
    const keys = pushKeys();
    expect(await syncPushSubscriptionAction(IDLE, form({ endpoint: PUSH_ENDPOINT, ...keys }))).toEqual({ ok: true });
    expect(db.select().from(pushSubscriptions).all()).toMatchObject([{ endpoint: PUSH_ENDPOINT, ...keys }]);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("es idempotente por endpoint: con la suscripción ya guardada, queda una sola fila con las claves de ahora", async () => {
    const db = resetNextMocks();
    await savePushSubscriptionAction(IDLE, form({ endpoint: PUSH_ENDPOINT, ...pushKeys() }));
    const keys = pushKeys();
    expect(await syncPushSubscriptionAction(IDLE, form({ endpoint: PUSH_ENDPOINT, ...keys }))).toEqual({ ok: true });
    expect(db.select().from(pushSubscriptions).all()).toMatchObject([{ endpoint: PUSH_ENDPOINT, ...keys }]);
  });

  it("valida igual que al activar: un endpoint fuera de la lista no se guarda y lo dice", async () => {
    const db = resetNextMocks();
    expect(await syncPushSubscriptionAction(IDLE, form({ endpoint: "https://127.0.0.1/x", ...pushKeys() }))).toMatchObject({
      ok: false,
      error: "Ese servicio de avisos no está permitido",
    });
    expect(db.select().from(pushSubscriptions).all()).toEqual([]);
  });
});

describe("setReminderAction", () => {
  it("prende y apaga un aviso", async () => {
    const db = resetNextMocks();
    expect(await setReminderAction(IDLE, form({ aviso: "peso", activo: "1" }))).toEqual({ ok: true });
    expect(getReminderSettings(db).peso).toBe(true);
    expect(await setReminderAction(IDLE, form({ aviso: "peso" }))).toEqual({ ok: true });
    expect(getReminderSettings(db).peso).toBe(false);
    expect(await setReminderAction(IDLE, form({ aviso: "siesta", activo: "1" }))).toMatchObject({ ok: false, error: "Aviso inválido" });
  });
});

describe("requestTestPushAction", () => {
  it("deja el pedido para el worker", async () => {
    const db = resetNextMocks();
    expect(await requestTestPushAction()).toEqual({ ok: true });
    expect(db.select().from(appSettings).all().map((s) => s.key)).toEqual([TEST_PUSH_KEY]);
  });
});
