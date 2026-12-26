import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

const SOURCE = readFileSync(path.resolve("public/sw.js"), "utf8");
const ORIGIN = "https://app.example.ts.net:8443";

type Listener = (event: object) => void;
type FakeWindow = { url: string; focus: () => Promise<unknown>; navigate?: (url: string) => Promise<unknown> };

/** Una ventana de la app, como un WindowClient: focus() devuelve la misma ventana. Con `navigate: false`, sin navigate. */
function appWindow(route: string, { navigate = true } = {}) {
  const window: FakeWindow = { url: `${ORIGIN}${route}`, focus: vi.fn(async () => window) };
  if (navigate) window.navigate = vi.fn(async (url: string) => ({ ...window, url }));
  return window;
}

/** URLs que no son de la app: un aviso con cualquiera de estas abre la app en "/". */
const FOREIGN_URLS = ["https://evil.example/robar", "//evil.example", "/\\evil.example", "javascript:alert(1)", "data:text/html,x"];

/** Carga public/sw.js con un `self` falso. dispatch espera lo que el handler pasó a waitUntil. */
function loadWorker(windows: FakeWindow[] = []) {
  const listeners = new Map<string, Listener>();
  const showNotification = vi.fn<(title: string, options: object) => Promise<void>>(async () => {});
  const openWindow = vi.fn<(url: string) => Promise<null>>(async () => null);
  const self = {
    location: { origin: ORIGIN },
    registration: { showNotification },
    clients: { matchAll: async () => windows, openWindow },
    addEventListener: (type: string, listener: Listener) => void listeners.set(type, listener),
  };
  vm.runInNewContext(SOURCE, { self, URL });
  const dispatch = async (type: string, event: object) => {
    const pending: Promise<unknown>[] = [];
    listeners.get(type)?.({ ...event, waitUntil: (promise: Promise<unknown>) => void pending.push(promise) });
    await Promise.all(pending);
  };
  return { listeners, showNotification, openWindow, dispatch };
}

describe("public/sw.js", () => {
  it("escucha solo push y notificationclick: sin fetch ni cache", () => {
    expect([...loadWorker().listeners.keys()].sort()).toEqual(["notificationclick", "push"]);
    expect(SOURCE).not.toMatch(/caches|addEventListener\("fetch"/);
    expect(SOURCE).not.toMatch(/onfetch|\bfetch\(/);
  });

  it("push muestra el aviso con su título, cuerpo, tag y la ruta de la app", async () => {
    const sw = loadWorker();
    const payload = { title: "Agua", body: "Llevás 750 de 2.500 ml.", url: "/agregar?fecha=2026-11-13&comida=cena", tag: "aviso-agua" };
    await sw.dispatch("push", { data: { json: () => payload } });
    expect(sw.showNotification).toHaveBeenCalledWith("Agua", {
      body: "Llevás 750 de 2.500 ml.",
      tag: "aviso-agua",
      data: { url: "/agregar?fecha=2026-11-13&comida=cena" },
    });
  });

  it("una URL que no es de la app o un payload roto igual muestran un aviso, que abre la app en /", async () => {
    const sw = loadWorker();
    for (const url of FOREIGN_URLS) await sw.dispatch("push", { data: { json: () => ({ title: "x", body: "y", url }) } });
    await sw.dispatch("push", {
      data: {
        json: () => {
          throw new SyntaxError("no es JSON");
        },
      },
    });
    await sw.dispatch("push", { data: null });
    const shown = sw.showNotification.mock.calls.map(([title, options]) => [title, (options as { data: { url: string } }).data.url]);
    expect(shown).toEqual([...FOREIGN_URLS.map(() => ["x", "/"]), ["Fit", "/"], ["Fit", "/"]]);
  });

  it("notificationclick cierra el aviso y enfoca la ventana que ya está en esa ruta, sin navegar", async () => {
    const otra = appWindow("/ajustes");
    const progreso = appWindow("/progreso");
    const sw = loadWorker([otra, progreso]);
    const close = vi.fn();
    await sw.dispatch("notificationclick", { notification: { data: { url: "/progreso" }, close } });
    expect(close).toHaveBeenCalled();
    expect(progreso.focus).toHaveBeenCalled();
    expect(progreso.navigate).not.toHaveBeenCalled();
    expect(otra.focus).not.toHaveBeenCalled();
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it("con la app abierta en otra ruta, enfoca esa ventana y la lleva a la del aviso; nunca fuera de la app", async () => {
    const ajustes = appWindow("/ajustes");
    const sw = loadWorker([ajustes]);
    await sw.dispatch("notificationclick", { notification: { data: { url: "/agregar?fecha=2026-11-13&comida=cena" }, close: vi.fn() } });
    for (const url of FOREIGN_URLS) await sw.dispatch("notificationclick", { notification: { data: { url }, close: vi.fn() } });
    expect(ajustes.focus).toHaveBeenCalledTimes(1 + FOREIGN_URLS.length);
    expect(ajustes.navigate).toHaveBeenCalledTimes(1 + FOREIGN_URLS.length);
    expect(ajustes.navigate).toHaveBeenNthCalledWith(1, `${ORIGIN}/agregar?fecha=2026-11-13&comida=cena`);
    FOREIGN_URLS.forEach((_, i) => expect(ajustes.navigate).toHaveBeenNthCalledWith(i + 2, `${ORIGIN}/`));
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it("una ventana que no puede navegar (sin navigate, o que lo rechaza) queda enfocada donde estaba", async () => {
    const sinNavigate = appWindow("/ajustes", { navigate: false });
    await loadWorker([sinNavigate]).dispatch("notificationclick", { notification: { data: { url: "/progreso" }, close: vi.fn() } });
    expect(sinNavigate.focus).toHaveBeenCalled();

    const noControlada = appWindow("/ajustes");
    noControlada.navigate = vi.fn(async () => {
      throw new TypeError("no la controla este service worker");
    });
    const sw = loadWorker([noControlada]);
    await sw.dispatch("notificationclick", { notification: { data: { url: "/progreso" }, close: vi.fn() } });
    expect(noControlada.focus).toHaveBeenCalled();
    expect(sw.openWindow).not.toHaveBeenCalled();
  });

  it("sin ninguna ventana de la app, abre una; nunca fuera de la app", async () => {
    const sw = loadWorker();
    await sw.dispatch("notificationclick", { notification: { data: { url: "/agregar?fecha=2026-11-13&comida=cena" }, close: vi.fn() } });
    for (const url of FOREIGN_URLS) await sw.dispatch("notificationclick", { notification: { data: { url }, close: vi.fn() } });
    expect(sw.openWindow.mock.calls).toEqual([[`${ORIGIN}/agregar?fecha=2026-11-13&comida=cena`], ...FOREIGN_URLS.map(() => [`${ORIGIN}/`])]);
  });
});
