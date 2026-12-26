import { expect, test, type Page } from "@playwright/test";
import { esperarHidratacion } from "./hidratacion";

/**
 * Apariencia (Ajustes): Automático sigue al sistema, Claro y Oscuro lo fuerzan y quedan en localStorage.
 * No toca la base. Cada test arranca con un contexto nuevo, o sea sin tema guardado.
 */

const FONDO_CLARO = "rgb(242, 239, 232)";
const FONDO_OSCURO = "rgb(15, 16, 19)";
const LIMA = "rgb(198, 255, 0)";
const TINTA = "rgb(17, 19, 24)";

const fondo = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

/** Cuántos meta theme-color hay y cuál usa el navegador: el primero cuyo media coincide. */
const themeColor = (page: Page) =>
  page.evaluate(() => {
    const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    const vigente = metas.find((m) => !m.media || matchMedia(m.media).matches);
    return { metas: metas.length, color: vigente?.content ?? null };
  });

/** Carga completa y espera a que React hidrate: un clic antes no pasa por onChange. */
async function abrirAjustes(page: Page) {
  await page.goto("/ajustes");
  await expect(page.getByRole("group", { name: "Apariencia" })).toBeVisible();
  await esperarHidratacion(page.getByRole("radio", { name: "Automático" }));
}

test("el script del tema va sincrónico en el <head>, antes del primer pintado", async ({ request }) => {
  const html = await (await request.get("/")).text();
  const head = html.slice(0, html.indexOf("</head>"));
  expect(head).toContain('<script src="/tema.js"></script>');
  const res = await request.get("/tema.js");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("javascript");
});

test("Oscuro fuerza el grafito y sigue después de recargar", async ({ page }) => {
  await abrirAjustes(page);
  await expect(page.getByRole("radio", { name: "Automático" })).toBeChecked();
  await expect(page.locator("html")).not.toHaveAttribute("data-tema");

  await page.getByRole("radio", { name: "Oscuro" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
  expect(await fondo(page)).toBe(FONDO_OSCURO);
  expect(await themeColor(page)).toEqual({ metas: 2, color: "#0F1013" });
  expect(await page.evaluate(() => localStorage.getItem("fit-tema"))).toBe("oscuro");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
  expect(await fondo(page)).toBe(FONDO_OSCURO);
  await expect(page.getByRole("radio", { name: "Oscuro" })).toBeChecked();
  // Dos: si tema.js cambiara el content, React no reconocería el meta al hidratar y crearía otro.
  expect(await themeColor(page)).toEqual({ metas: 2, color: "#0F1013" });
});

test("Claro gana aunque el sistema esté en oscuro, y Automático vuelve a seguir al sistema", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await abrirAjustes(page);
  expect(await fondo(page)).toBe(FONDO_OSCURO);

  await page.getByRole("radio", { name: "Claro" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "claro");
  expect(await fondo(page)).toBe(FONDO_CLARO);
  expect(await themeColor(page)).toEqual({ metas: 2, color: "#F2EFE8" });

  await page.getByRole("radio", { name: "Automático" }).check();
  await expect(page.locator("html")).not.toHaveAttribute("data-tema");
  expect(await fondo(page)).toBe(FONDO_OSCURO);
  expect(await themeColor(page)).toEqual({ metas: 2, color: "#0F1013" });
  expect(await page.evaluate(() => localStorage.getItem("fit-tema"))).toBeNull();

  await page.emulateMedia({ colorScheme: "light" });
  expect(await fondo(page)).toBe(FONDO_CLARO);
  expect(await themeColor(page)).toEqual({ metas: 2, color: "#F2EFE8" });
});

test("con Claro elegido y el sistema en oscuro, el dato del día va en tinta, con su bloque", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await abrirAjustes(page);
  await page.getByRole("radio", { name: "Claro" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "claro");

  await page.goto("/");
  expect(await fondo(page)).toBe(FONDO_CLARO);
  const resaltador = page.locator(".resaltador").filter({ visible: true }).first();
  await expect(resaltador).toHaveCSS("color", TINTA);
  // El aire del bloque, que en grafito se saca: el @media del sistema tiene que respetar data-tema.
  await expect(resaltador).not.toHaveCSS("padding-left", "0px");

  // Control: sin data-tema (Automático) y con el sistema en oscuro, el mismo dato va en grafito.
  await page.evaluate(() => document.documentElement.removeAttribute("data-tema"));
  expect(await fondo(page)).toBe(FONDO_OSCURO);
  await expect(resaltador).toHaveCSS("color", LIMA);
  await expect(resaltador).toHaveCSS("padding-left", "0px");
});

test("con Oscuro elegido, Hoy también va en grafito, al navegar y al cargarla de cero", async ({ page }) => {
  await abrirAjustes(page);
  await page.getByRole("radio", { name: "Oscuro" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");

  // Navegación del cliente: Next vuelve a crear los meta theme-color y tema.js los corrige.
  await page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Hoy", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("region", { name: "Resumen del día" })).toBeVisible();
  expect(await fondo(page)).toBe(FONDO_OSCURO);
  await expect.poll(() => themeColor(page)).toEqual({ metas: 2, color: "#0F1013" });

  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
  expect(await fondo(page)).toBe(FONDO_OSCURO);
  expect(await themeColor(page)).toEqual({ metas: 2, color: "#0F1013" });
  // El dato del día: en grafito, lima sin bloque y sin su aire, alineado con el texto de al lado.
  const resaltador = page.locator(".resaltador").filter({ visible: true }).first();
  await expect(resaltador).toBeVisible();
  await expect(resaltador).toHaveCSS("color", LIMA);
  await expect(resaltador).toHaveCSS("padding-left", "0px");
});
