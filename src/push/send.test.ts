import { describe, expect, it, vi } from "vitest";
import { pushSubscriptions } from "@/db/schema";
import { sendToAll, type PushMessage, type PushResult, type PushSender } from "@/push/send";
import { listPushSubscriptions } from "@/push/subscriptions";
import { testDb } from "@/test/db";
import { makePushSubscription, PUSH_ENDPOINT, pushKeys } from "@/test/factories";

const MESSAGE: PushMessage = { title: "¿Qué almorzaste?", body: "Todavía no registraste el almuerzo.", url: "/", tag: "aviso-almuerzo" };

/** Un PushSender que responde lo que diga `results` para cada endpoint (ok por defecto), o tira el error dado. */
function sender(results: Record<string, PushResult | Error> = {}) {
  const send = vi.fn<PushSender["send"]>(async (target) => {
    const result = results[target.endpoint] ?? { ok: true };
    if (result instanceof Error) throw result;
    return result;
  });
  return { send };
}

describe("sendToAll", () => {
  it("manda a cada suscripción y cuenta", async () => {
    const db = testDb();
    makePushSubscription(db, `${PUSH_ENDPOINT}a`);
    makePushSubscription(db, `${PUSH_ENDPOINT}b`);
    const push = sender();
    expect(await sendToAll(db, push, MESSAGE, vi.fn())).toEqual({ sent: 2, removed: 0, failed: 0 });
    expect(push.send).toHaveBeenCalledWith(expect.objectContaining({ endpoint: `${PUSH_ENDPOINT}a` }), MESSAGE);
  });

  it("404 o 410 borra la suscripción; otro error la deja, y el log no lleva el endpoint", async () => {
    const db = testDb();
    makePushSubscription(db, `${PUSH_ENDPOINT}vencida`);
    makePushSubscription(db, `${PUSH_ENDPOINT}lenta`);
    makePushSubscription(db, `${PUSH_ENDPOINT}rota`);
    const log = vi.fn();
    const push = sender({
      [`${PUSH_ENDPOINT}vencida`]: { ok: false, gone: true, status: 410, error: "WebPushError" },
      [`${PUSH_ENDPOINT}lenta`]: { ok: false, gone: false, status: 429, error: "WebPushError" },
      [`${PUSH_ENDPOINT}rota`]: new TypeError("algo se rompió"),
    });
    expect(await sendToAll(db, push, MESSAGE, log)).toEqual({ sent: 0, removed: 1, failed: 2 });
    expect(listPushSubscriptions(db).map((s) => s.endpoint)).toEqual([`${PUSH_ENDPOINT}lenta`, `${PUSH_ENDPOINT}rota`]);
    expect(log).toHaveBeenCalledWith("aviso a web.push.apple.com: falló (429)");
    expect(log.mock.calls.flat().join(" ")).not.toContain(PUSH_ENDPOINT);
  });

  it("una fila con un endpoint fuera de la lista no recibe nada y se borra", async () => {
    const db = testDb();
    db.insert(pushSubscriptions).values({ endpoint: "https://169.254.169.254/latest", ...pushKeys() }).run();
    const push = sender();
    expect(await sendToAll(db, push, MESSAGE, vi.fn())).toEqual({ sent: 0, removed: 1, failed: 0 });
    expect(push.send).not.toHaveBeenCalled();
  });
});
