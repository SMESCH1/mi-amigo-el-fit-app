import { expect, test, type Page } from "@playwright/test";
import { addDays } from "../src/lib/dates";
import { esperarHidratacion } from "./hidratacion";

// Lo interpreta el worker con el proveedor falso (playwright.prod.config.ts): "2 bananas" elige Banana del seed,
// "fallar" nunca valida y "falla una vez" valida recién al reintentar. Días propios, para no tocar los otros specs.
test.describe.configure({ mode: "serial" });

/**
 * Con --repeat-each (para cazar intermitentes), cada vuelta usa un día propio y su propio "falla una vez", que el
 * proveedor falso cuenta por texto: si no, la segunda vuelta encuentra las bananas de la primera.
 */
const vuelta = () => test.info().repeatEachIndex;
const dia = () => addDays("2026-03-10", vuelta());

/**
 * Plan 9: "lo mismo que ayer" copia de ayerDeOtro() a otroDia(); vacio() no tiene nada el día anterior. Desde abril,
 * lejos de dia(), y diez días por vuelta.
 */
const ayerDeOtro = () => addDays("2026-04-01", 10 * vuelta());
const otroDia = () => addDays(ayerDeOtro(), 1);
const vacio = () => addDays(ayerDeOtro(), 5);
/** H17: el día del atajo que se carga y después se vuelve con el atrás. */
const deVuelta = () => addDays(ayerDeOtro(), 7);

async function escribir(page: Page, comida: string, texto: string, fecha = dia()) {
  await page.goto(`/agregar?fecha=${fecha}&comida=${comida}&vista=texto`);
  const campo = page.getByRole("textbox", { name: "¿Qué comiste?" });
  await esperarHidratacion(campo);
  await campo.fill(texto);
  await page.getByRole("button", { name: "Interpretar" }).click();
  await expect(page).toHaveURL(new RegExp(`fecha=${fecha}$`));
}

test("un texto se convierte en entradas sin revisar, sin recargar la página", async ({ page }) => {
  await escribir(page, "cena", "2 bananas");
  const cena = page.getByTestId("comida-cena");
  await expect(cena.getByText("Banana")).toBeVisible();
  await expect(cena.getByText("sin revisar")).toBeVisible();
  await expect(cena.getByText("procesando…")).toHaveCount(0);
});

test("Reintentar vuelve a mandar un texto que falló, y esta vez se carga", async ({ page }) => {
  // "falla una vez": el proveedor falso no valida las dos primeras extracciones y después responde bien.
  await escribir(page, "merienda", vuelta() ? `falla una vez ${vuelta()}` : "falla una vez");
  const merienda = page.getByTestId("comida-merienda");
  await expect(merienda.getByText("No se pudo interpretar.")).toBeVisible();
  await merienda.getByRole("button", { name: "Reintentar" }).click();
  await expect(merienda.getByText("sin revisar")).toBeVisible();
  await expect(merienda.getByText("No se pudo interpretar.")).toHaveCount(0);
});

test("un texto que no se pudo interpretar ofrece cargar a mano o descartar", async ({ page }) => {
  const DIA = dia();
  await escribir(page, "almuerzo", "fallar");
  const almuerzo = page.getByTestId("comida-almuerzo");
  await expect(almuerzo.getByText("No se pudo interpretar.")).toBeVisible();
  await expect(almuerzo.getByRole("button", { name: "Reintentar" })).toBeVisible();

  await almuerzo.getByRole("link", { name: "Cargar a mano" }).click();
  await expect(page).toHaveURL(new RegExp(`/agregar\\?fecha=${DIA}&comida=almuerzo&q=fallar$`));
  await expect(page.getByRole("searchbox", { name: "Buscar alimento" })).toHaveValue("fallar");

  await page.goto(`/?fecha=${DIA}`);
  await almuerzo.getByRole("button", { name: "Descartar" }).click();
  await almuerzo.getByRole("button", { name: "Sí, descartar" }).click();
  await expect(almuerzo.getByText("fallar")).toHaveCount(0);
});

test("Ajustes muestra el worker activo y el último texto interpretado", async ({ page }) => {
  await page.goto("/ajustes");
  await expect(page.getByText("Worker activo")).toBeVisible();
  await expect(page.getByText(/Último texto interpretado/)).toBeVisible();
});

test("confirmar una entrada sin revisar la deja en ok; el detalle dice de dónde sale y qué escribiste (plan 9)", async ({ page }) => {
  await escribir(page, "desayuno", "1 banana");
  const desayuno = page.getByTestId("comida-desayuno");
  await expect(desayuno.getByText("sin revisar")).toBeVisible();

  await desayuno.getByRole("link", { name: /Banana/ }).click();
  await expect(page.getByText("Sin revisar: confirmá los gramos o corregilos.")).toBeVisible();
  await expect(page.getByText("Un alimento tuyo")).toBeVisible();
  await expect(page.getByText("«1 banana»")).toBeVisible();
  await page.getByRole("button", { name: "Confirmar" }).click();

  await expect(page).toHaveURL(new RegExp(`fecha=${dia()}$`));
  await expect(desayuno.getByRole("link", { name: /Banana/ })).toBeVisible();
  await expect(desayuno.getByText("sin revisar")).toHaveCount(0);
});

test("un candidato que contradice el texto no se ofrece: «arroz integral» no elige el blanco (plan 9)", async ({ page }) => {
  // En la primera vuelta, sin el filtro, el proveedor falso elegiría el primero que dice "arroz": el blanco, más usado
  // desde circuito-diario.spec.ts.
  await escribir(page, "almuerzo", "arroz integral");
  const almuerzo = page.getByTestId("comida-almuerzo");
  await expect(almuerzo.getByText("Arroz integral hervido")).toBeVisible();
  await expect(almuerzo.getByText("sin revisar")).toBeVisible();
  await expect(almuerzo.getByText("Arroz blanco hervido")).toHaveCount(0);
});

test("un atajo carga sin Claude: un alimento tuyo con su porción habitual (plan 9)", async ({ page }) => {
  await escribir(page, "colacion", "Arroz blanco hervido");
  const colacion = page.getByTestId("comida-colacion");
  await expect(colacion.getByText("Arroz blanco hervido")).toBeVisible();
  await expect(colacion.getByText("150 g")).toBeVisible();
  // Lo que pasa por Claude siempre llega sin revisar: esto no pasó.
  await expect(colacion.getByText("sin revisar")).toHaveCount(0);
});

test("«lo mismo que ayer» copia la comida del día anterior, y si no hay nada lo dice (plan 9)", async ({ page }) => {
  await escribir(page, "colacion", "200 g de arroz integral hervido", ayerDeOtro());
  await escribir(page, "colacion", "lo mismo que ayer", otroDia());
  const colacion = page.getByTestId("comida-colacion");
  await expect(colacion.getByText("Arroz integral hervido")).toBeVisible();
  await expect(colacion.getByText("200 g")).toBeVisible();
  await expect(colacion.getByText("sin revisar")).toHaveCount(0);

  await page.goto(`/agregar?fecha=${vacio()}&comida=colacion&vista=texto`);
  const campo = page.getByRole("textbox", { name: "¿Qué comiste?" });
  await esperarHidratacion(campo);
  await campo.fill("lo mismo que ayer");
  await page.getByRole("button", { name: "Interpretar" }).click();
  await expect(page.getByText("No hay nada en la colación de ayer")).toBeVisible();
});

test("cambiar el alimento de una entrada sin revisar enseña el nombre, lo dice y se borra desde Ajustes (plan 9, H13)", async ({ page }) => {
  // El proveedor falso no encuentra nada para "fruta" y la estima. En otra vuelta, elige esa misma estimación.
  // El nombre se aprende en "Durazno de prueba", que en la semilla no es propio (como uno de ARGENFOODS). Al final se
  // borra desde Ajustes, así la vuelta siguiente lo aprende de nuevo.
  await escribir(page, "cena", "una fruta", otroDia());
  const cena = page.getByTestId("comida-cena");
  await expect(cena.getByText("sin revisar")).toBeVisible();

  await cena.getByRole("link", { name: /fruta/ }).click();
  await expect(page.getByText("Estimado por Claude, sin confirmar")).toBeVisible();
  await page.getByRole("link", { name: "Cambiar alimento" }).click();
  await page.getByRole("searchbox", { name: "Buscar alimento" }).fill("durazno");
  await page.getByRole("link", { name: /Durazno de prueba/ }).click();
  await page.getByRole("button", { name: "Cambiar", exact: true }).click();

  // Aprender cambia lo que devuelve la búsqueda: el detalle lo dice y deja deshacerlo.
  await expect(page).toHaveURL(/\/entrada\/\d+\?aprendido=1$/);
  await expect(page.getByText("Aprendí «fruta» para Durazno de prueba.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Deshacer" })).toBeVisible();

  await page.goto(`/agregar?fecha=${otroDia()}&comida=cena`);
  const buscador = page.getByRole("searchbox", { name: "Buscar alimento" });
  await esperarHidratacion(buscador);
  await buscador.fill("fruta");
  await expect(page.getByRole("link", { name: /Durazno de prueba/ })).toBeVisible();

  await page.goto("/ajustes");
  await page.getByRole("link", { name: /Nombres aprendidos/ }).click();
  const borrar = page.getByRole("button", { name: "Borrar el nombre fruta de Durazno de prueba" });
  await esperarHidratacion(borrar);
  await borrar.click();
  await page.getByRole("button", { name: "Sí, borrar el nombre fruta de Durazno de prueba" }).click();
  await expect(page.getByText("Todavía no aprendí ningún nombre de ARGENFOODS ni de Open Food Facts.")).toBeVisible();
  await expect(borrar).toHaveCount(0);
});

test("después de un envío que salió bien, la pestaña Texto queda vacía al volver con el atrás (H17)", async ({ page }) => {
  // Si quedara el texto, otro "Interpretar" cargaría el atajo de nuevo, en "ok". Es un control de regresión: sin el
  // vaciado de text-entry.tsx también pasa (2026-11-13), porque el redirect es replace y FreshOnNavigate remonta la hoja.
  const fecha = deVuelta();
  await page.goto(`/agregar?fecha=${fecha}&comida=merienda`);
  const pestana = page.getByRole("link", { name: "Texto", exact: true });
  await esperarHidratacion(pestana);
  await pestana.click();
  const campo = page.getByRole("textbox", { name: "¿Qué comiste?" });
  await esperarHidratacion(campo);
  await campo.fill("Arroz blanco hervido");
  await page.getByRole("button", { name: "Interpretar" }).click();
  await expect(page).toHaveURL(new RegExp(`fecha=${fecha}$`));
  await expect(page.getByTestId("comida-merienda").getByText("Arroz blanco hervido")).toBeVisible();

  // El atrás vuelve a la hoja (la entrada de Texto la reemplazó el redirect) y de ahí, a la pestaña Texto.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/agregar\\?fecha=${fecha}&comida=merienda$`));
  await page.getByRole("link", { name: "Texto", exact: true }).click();
  await expect(page).toHaveURL(/vista=texto$/);
  await expect(page.getByRole("textbox", { name: "¿Qué comiste?" })).toHaveValue("");
});
