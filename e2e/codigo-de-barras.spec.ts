import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { esperarHidratacion } from "./hidratacion";

// Sin red: e2e/seed.ts deja en off_cache un producto (7791234567898) y un código que OFF no tiene (7790000000003).
// Usa un día propio, para no tocar lo que esperan los otros specs.
test.describe.configure({ mode: "serial" });

const DIA = "2026-02-10";
const enDia = new RegExp(`fecha=${DIA}$`);
const FOTO = path.resolve("e2e/fixtures/ean13-7791234567898.png");

async function abrirEscaner(page: Page, comida: string) {
  await page.goto(`/agregar?fecha=${DIA}&comida=${comida}&vista=escanear`);
  // La hoja entra con una carga completa: hay que esperar a que hidrate antes de escribir.
  await esperarHidratacion(page.getByLabel("Código de barras"));
}

test("un código tipeado que está en Open Food Facts va a los gramos", async ({ page }) => {
  await abrirEscaner(page, "merienda");
  await expect(page.getByLabel("Sacar una foto del código")).toBeAttached();
  await page.getByLabel("Código de barras").fill("7791234567898");
  await page.getByRole("button", { name: "Buscar código" }).click();
  await expect(page.getByRole("heading", { name: "Galletitas de prueba" })).toBeVisible();
  await page.getByRole("textbox", { name: "Gramos" }).fill("30");
  await page.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(page).toHaveURL(enDia);
  await expect(page.getByTestId("comida-merienda").getByText("Galletitas de prueba")).toBeVisible();
});

test("una foto del código hace lo mismo, con el lector servido desde la app", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") problems.push(msg.text());
  });
  page.on("pageerror", (err) => problems.push(err.message));
  await abrirEscaner(page, "cena");
  // Con otro Content-Type, la compilación en streaming falla y Emscripten cae a otra vía con un warn, no un error.
  const wasm = page.waitForResponse((res) => new URL(res.url()).pathname === "/zxing/zxing_reader.wasm");
  await page.getByLabel("Sacar una foto del código").setInputFiles(FOTO);
  await expect(page.getByRole("heading", { name: "Galletitas de prueba" })).toBeVisible();
  const res = await wasm;
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/wasm");
  expect(problems).toEqual([]);
});

test("un código que Open Food Facts no tiene abre el alta y vuelve a los gramos", async ({ page }) => {
  await abrirEscaner(page, "colacion");
  await page.getByLabel("Código de barras").fill("7790000000003");
  await page.getByRole("button", { name: "Buscar código" }).click();
  await expect(page).toHaveURL(/\/nuevo-alimento\?codigo=7790000000003&fecha=2026-02-10&comida=colacion$/);
  await expect(page.getByText("Open Food Facts no lo tiene")).toBeVisible();
  await page.getByLabel("Nombre", { exact: true }).fill("Alfajor de prueba");
  await page.getByLabel("Calorías (kcal)").fill("450");
  await page.getByLabel("Proteína (g)").fill("5");
  await page.getByLabel("Carbohidratos (g)").fill("60");
  await page.getByLabel("Grasa (g)").fill("20");
  await page.getByRole("button", { name: "Crear alimento" }).click();
  await expect(page.getByRole("heading", { name: "Alfajor de prueba" })).toBeVisible();
  await page.getByRole("textbox", { name: "Gramos" }).fill("50");
  await page.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(page).toHaveURL(enDia);
  await expect(page.getByTestId("comida-colacion").getByText("Alfajor de prueba")).toBeVisible();

  // La próxima vez, el código ya es de un alimento propio.
  await abrirEscaner(page, "colacion");
  await page.getByLabel("Código de barras").fill("7790000000003");
  await page.getByRole("button", { name: "Buscar código" }).click();
  await expect(page.getByRole("heading", { name: "Alfajor de prueba" })).toBeVisible();
});

test("un código mal escrito avisa", async ({ page }) => {
  await abrirEscaner(page, "merienda");
  await page.getByLabel("Código de barras").fill("7791234567890");
  const buscar = page.getByRole("button", { name: "Buscar código" });
  await buscar.click();
  // Dentro del formulario: el anunciador de rutas de Next (#__next-route-announcer__) también es un "alert".
  await expect(page.locator("form").filter({ has: buscar }).getByRole("alert")).toHaveText(
    "Ese código no es válido: revisá los números",
  );
});
