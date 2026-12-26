import { expect, request, test, type Page } from "@playwright/test";
import { addDays, todayAR } from "../src/lib/dates";

/**
 * Corre solo con playwright.prod.config.ts: build de producción, con DEV_TAILSCALE_LOGIN definida a propósito.
 * El header de Tailscale lo agrega la config (extraHTTPHeaders), como tailscale serve.
 */

/**
 * Un prefetch de un link (`?_rsc=`) de la app que el `page.goto` siguiente cortó a la mitad. WebKit lo anota como
 * error de JS ("Fetch API cannot load http://…?_rsc=… due to access control checks.") aunque sea del mismo origen, y
 * Playwright lo entrega como pageerror, partido en name ("Fetch API cannot load http") y message ("/127.0.0.1:…").
 * Con la máquina cargada, los links piden sus prefetch después de networkidle, y esperar la hidratación no alcanza
 * (2026-11-13, en /ajustes/alimentos). No es un error de la app: Next calla lo mismo de su lado cuando la página se
 * descarga (`isPageUnloading` en fetch-server-response.js). Una violación de la CSP dice otra cosa ("Refused to…").
 */
function isCutPrefetch(text: string, host: string): boolean {
  const escapedHost = host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = `^Fetch API cannot load https?\\W+${escapedHost}/\\S*[?&]_rsc=\\S* due to access control checks\\.$`;
  return new RegExp(pattern).test(text);
}

/** Junta los errores de consola y de página. En WebKit, una violación de CSP llega como console "error". */
function collectProblems(page: Page, baseURL: string | undefined): string[] {
  const host = new URL(baseURL ?? "http://127.0.0.1").host;
  const problems: string[] = [];
  const add = (text: string) => {
    if (!isCutPrefetch(text, host)) problems.push(`${page.url()}: ${text}`);
  };
  page.on("console", (msg) => {
    if (msg.type() === "error") add(msg.text());
  });
  page.on("pageerror", (err) => add(`${err.name}: ${err.message}`));
  return problems;
}

test("sin el header de Tailscale, todo responde 403, con los headers de seguridad", async ({ baseURL }) => {
  // fetch de Node y no request.newContext(): el contexto de Playwright hereda extraHTTPHeaders de la config
  // y mandaría el header igual. DEV_TAILSCALE_LOGIN está definida: producción la tiene que ignorar.
  for (const url of ["/", "/metas", "/api/alimentos?q=arroz", "/manifest.webmanifest", "/icon"]) {
    expect((await fetch(new URL(url, baseURL))).status, url).toBe(403);
  }
  const forbidden = (await fetch(new URL("/", baseURL))).headers;
  expect(forbidden.get("x-frame-options")).toBe("DENY");
  expect(forbidden.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(forbidden.get("cache-control")).toBe("no-store");
});

test("con un login que no es el permitido, responde 403", async ({ baseURL }) => {
  const other = await request.newContext({
    baseURL,
    extraHTTPHeaders: { "Tailscale-User-Login": "otra@example.com" },
  });
  expect((await other.get("/")).status()).toBe(403);
  await other.dispose();
});

test("manda los headers de seguridad y no manda X-Powered-By", async ({ request: api }) => {
  const res = await api.get("/");
  expect(res.status()).toBe(200);
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  // Con las comillas: 'wasm-unsafe-eval' (el lector de códigos) sí va, y no habilita eval.
  expect(h["content-security-policy"]).not.toContain("'unsafe-eval'");
  expect(h["strict-transport-security"]).toBe("max-age=63072000");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("las pantallas cargan sin violaciones de CSP ni errores en la consola", async ({ page, baseURL }) => {
  const problems = collectProblems(page, baseURL);
  const ayer = addDays(todayAR(), -1);
  // Con Cache Components, un notFound() dentro de Suspense llega con status 200 (el shell sale antes):
  // las pantallas con datos se confirman por su contenido.
  // Ids de e2e/seed.ts: el alimento 1 es el arroz y la entrada 1, la avena del desayuno de ayer.
  const screens: Array<{ url: string; button?: string }> = [
    { url: "/" },
    { url: "/agregar" },
    { url: "/agregar/1", button: "Agregar" },
    { url: "/entrada/1", button: "Borrar" },
    { url: `/guardar-comida?fecha=${ayer}&comida=desayuno`, button: "Guardar" },
    { url: "/metas" },
    // Asistente de metas (plan 8): con el perfil de circuito-diario.spec.ts y la charla de metas-con-claude.spec.ts.
    { url: "/asistente-metas", button: "Enviar" },
    { url: "/ajustes" },
    { url: "/progreso" },
    { url: "/progreso?rango=90" },
    { url: "/ajustes/alimentos" },
    // El alimento 1 de la semilla es propio (source custom).
    { url: "/ajustes/alimentos/1", button: "Guardar cambios" },
    { url: "/ajustes/comidas" },
    // Plan 9, H13: los nombres aprendidos, y el detalle con ?aprendido=1 de una entrada que no salió de un texto.
    { url: "/ajustes/nombres-aprendidos" },
    { url: "/entrada/1?aprendido=1", button: "Borrar" },
    { url: "/nuevo-alimento", button: "Crear alimento" },
    { url: "/agregar?entrada=1" },
    { url: "/agregar/1?entrada=1", button: "Cambiar" },
    { url: "/agregar?vista=escanear", button: "Buscar código" },
    { url: "/nuevo-alimento?codigo=7790000000003&fecha=2026-02-10&comida=cena", button: "Crear alimento" },
  ];
  for (const { url, button } of screens) {
    const res = await page.goto(url);
    expect(res?.status(), url).toBe(200);
    await page.waitForLoadState("networkidle");
    // Next agrega este meta cuando la página termina en notFound() durante el streaming.
    await expect(page.locator('meta[name="robots"][content*="noindex"]'), url).toHaveCount(0);
    if (button) await expect(page.getByRole("button", { name: button, exact: true }), url).toBeVisible();
  }
  expect(problems).toEqual([]);
});

test("un código inválido en el alta termina en notFound() (control del meta del test de pantallas)", async ({ page }) => {
  // Con Cache Components el status es 200: lo que confirma el notFound() es el meta que agrega Next.
  await page.goto("/nuevo-alimento?codigo=123");
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
  await expect(page.getByRole("button", { name: "Crear alimento", exact: true })).toHaveCount(0);
});

test("el detector ignora solo un prefetch de la app cortado por la navegación (control del test de pantallas)", () => {
  const host = "127.0.0.1:3102";
  const cortado = (url: string) => `Fetch API cannot load ${url} due to access control checks.`;
  // Tal cual llegó el 2026-11-13: pageerror con name "Fetch API cannot load http" y el resto en message.
  expect(isCutPrefetch(cortado(`http: /${host}/ajustes?_rsc=r5o4xHBbg_p_5FqV`), host)).toBe(true);
  expect(isCutPrefetch(cortado(`http://${host}/agregar?fecha=2026-11-13&_rsc=5CB6`), host)).toBe(true);
  // Otro origen, sin _rsc, o cualquier otro error: cuentan.
  expect(isCutPrefetch(cortado("http: /example.com/x?_rsc=1"), host)).toBe(false);
  expect(isCutPrefetch(cortado(`http: /${host}/api/alimentos?q=arroz`), host)).toBe(false);
  const csp = `Refused to connect to http://${host}/?_rsc=1 because it does not appear in the connect-src directive`;
  expect(isCutPrefetch(csp, host)).toBe(false);
});

test("el detector de CSP detecta una violación (control del test anterior)", async ({ page, baseURL }) => {
  const problems = collectProblems(page, baseURL);
  await page.goto("/ajustes");
  await page.evaluate(() => {
    const img = document.createElement("img");
    img.src = "https://example.invalid/x.png";
    document.body.append(img);
  });
  await expect.poll(() => problems.join("\n")).toContain("Content Security Policy");
});
