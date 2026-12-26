import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { esperarHidratacion } from "./hidratacion";

// La lee el worker con el proveedor falso (playwright.prod.config.ts y scripts/worker.ts): tarda 1,5 s y devuelve la
// barrita de e2e/fixtures/etiqueta-prueba.json por porción (25 g), que la app pasa a 100 g. Una foto chica
// (etiqueta-ilegible.jpg, 64 px) no se puede leer. Día y código propios, para no tocar los otros specs.
test.describe.configure({ mode: "serial" });

const DIA = "2026-04-10";
const CODIGO = "7790000000010";
const FOTO = path.resolve("e2e/fixtures/etiqueta-prueba.jpg");
const ILEGIBLE = path.resolve("e2e/fixtures/etiqueta-ilegible.jpg");
/** La misma foto con un APP1 Exif y un GPS inventado (scripts/make-label-fixtures.mjs). */
const CON_EXIF = path.resolve("e2e/fixtures/etiqueta-exif.jpg");
const EXIF = Buffer.from("Exif\0\0", "latin1");

/** etiquetas/, al lado de la base del servidor de esta corrida (metadata de playwright.config.ts y de la de producción). */
function carpetaDeEtiquetas(testInfo: TestInfo): string {
  const databasePath = testInfo.config.metadata.databasePath as string | undefined;
  if (!databasePath) throw new Error("Falta metadata.databasePath en la configuración de Playwright");
  return path.join(path.dirname(databasePath), "etiquetas");
}

/** Errores de consola y de la página: una violación de la CSP (el canvas, blob:) aparece acá. */
function problemas(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") problems.push(msg.text());
  });
  page.on("pageerror", (err) => problems.push(err.message));
  return problems;
}

async function abrirAlta(page: Page, query = "") {
  await page.goto(`/nuevo-alimento${query}`);
  // La hoja entra con una carga completa: hay que esperar a que hidrate antes de subir la foto.
  await esperarHidratacion(page.getByLabel("Leer la etiqueta con una foto"));
}

/** getByRole y no getByLabel: con Activity puede quedar otra hoja escondida en el DOM. */
const campo = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });

test("una foto de la etiqueta precarga el alta, y el alimento se crea recién al tocar Crear alimento", async ({ page }) => {
  const problems = problemas(page);
  await abrirAlta(page, `?codigo=${CODIGO}&fecha=${DIA}&comida=merienda`);
  await page.getByLabel("Leer la etiqueta con una foto").setInputFiles(FOTO);

  await expect(page.getByText("Leyendo la etiqueta…")).toBeVisible();
  await expect(page).toHaveURL(/\/nuevo-alimento\?etiqueta=\d+$/);

  await expect(campo(page, "Nombre")).toHaveValue("Barrita de prueba");
  // Al llegar la lectura, el foco va al primer campo (VoiceOver), y el estado lo dice el mismo role="status".
  await expect(campo(page, "Nombre")).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Listo: revisá los valores" })).toBeVisible();
  await expect(campo(page, "Marca (opcional)")).toHaveValue("Marca Foto");
  await expect(campo(page, "Calorías (kcal)")).toHaveValue("452");
  await expect(campo(page, "Proteína (g)")).toHaveValue("6");
  await expect(campo(page, "Carbohidratos (g)")).toHaveValue("60");
  await expect(campo(page, "Grasa (g)")).toHaveValue("20");
  await expect(campo(page, "Porción habitual en g (opcional)")).toHaveValue("25");
  // El código y la comida salen del job: la URL ya no los trae.
  await expect(page.getByText(`Código ${CODIGO}`)).toBeVisible();

  // Nunca se guarda solo: hasta tocar Crear alimento, no está en la base.
  const antes = await page.request.get("/api/alimentos?q=barrita");
  expect((await antes.json()).items).toEqual([]);

  await page.getByRole("button", { name: "Crear alimento" }).click();
  await expect(page.getByRole("heading", { name: "Barrita de prueba" })).toBeVisible();
  await page.getByRole("textbox", { name: "Gramos" }).fill("25");
  await page.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`fecha=${DIA}$`));
  await expect(page.getByTestId("comida-merienda").getByText("Barrita de prueba")).toBeVisible();
  expect(problems).toEqual([]);
});

test("una foto que no se puede leer deja el alta vacía, para cargarla a mano", async ({ page }) => {
  const problems = problemas(page);
  await abrirAlta(page);
  await page.getByLabel("Leer la etiqueta con una foto").setInputFiles(ILEGIBLE);

  await expect(page.getByText("No se pudo leer la etiqueta")).toBeVisible();
  await expect(campo(page, "Nombre")).toHaveValue("");
  await expect(campo(page, "Calorías (kcal)")).toHaveValue("");
  await expect(page.getByLabel("Leer la etiqueta con una foto")).toBeAttached();
  expect(problems).toEqual([]);
});

/**
 * Guarda en window.__subidas, en base64, los archivos que la página le pasa a fetch en una acción (header Next-Action).
 * WebKit no expone la parte del archivo de un multipart en request.postDataBuffer(): se mira justo antes de que salga.
 */
async function capturarSubidas(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __subidas: string[] };
    w.__subidas = [];
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (init?.body instanceof FormData && new Headers(init.headers).has("next-action")) {
        for (const value of init.body.values()) {
          if (!(value instanceof Blob)) continue;
          const bytes = new Uint8Array(await value.arrayBuffer());
          let binary = "";
          for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          w.__subidas.push(btoa(binary));
        }
      }
      return original(input, init);
    };
  });
}

test("lo que se sube no lleva el EXIF del teléfono, y después de leerla no queda ninguna foto en el disco", async ({ page }, testInfo) => {
  const problems = problemas(page);
  expect(readFileSync(CON_EXIF).includes(EXIF)).toBe(true); // la de prueba sí lo trae
  await capturarSubidas(page);
  await abrirAlta(page);
  await page.getByLabel("Leer la etiqueta con una foto").setInputFiles(CON_EXIF);
  await expect(page).toHaveURL(/\/nuevo-alimento\?etiqueta=\d+$/);

  // Lo que subió readLabelAction: un solo archivo, el JPEG que armó el canvas, sin el segmento Exif.
  const subidas = await page.evaluate(() => (window as unknown as { __subidas: string[] }).__subidas);
  expect(subidas).toHaveLength(1);
  const subida = Buffer.from(subidas[0], "base64");
  expect([...subida.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(subida.includes(EXIF)).toBe(false);

  // El worker la lee y la borra al terminar: se mira la carpeta recién con el alta precargada.
  await expect(campo(page, "Nombre")).toHaveValue("Barrita de prueba");
  await expect.poll(() => readdirSync(carpetaDeEtiquetas(testInfo))).toEqual([]);
  expect(problems).toEqual([]);
});
