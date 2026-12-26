import { expect, test, type Page } from "@playwright/test";
import { addDays, todayAR } from "../src/lib/dates";
import { esperarHidratacion } from "./hidratacion";

// Después de circuito-diario.spec.ts: 82,5 kg hoy y metas de 2.000 kcal. Lo que toca el diario va en días
// propios y se deshace al final, porque después corren hoja-de-carga y produccion con la misma base.
test.describe.configure({ mode: "serial" });

const DIA = "2026-01-15";
const OTRO_DIA = "2026-01-16";
const enDia = (fecha: string) => new RegExp(`fecha=${fecha}$`);

/**
 * Carga completa de la hoja de carga, esperando a que React hidrate el buscador antes de escribir. Es un input
 * controlado: un fill antes de hidratar queda en el campo pero no pasa por onChange, y no busca.
 */
async function abrirHojaDeCarga(page: Page, url: string) {
  await page.goto(url);
  await esperarHidratacion(page.getByRole("searchbox", { name: "Buscar alimento" }));
}

test("progreso: registrar y borrar un peso, y cargar una medida", async ({ page }) => {
  await page.goto("/progreso");
  await expect(page.getByTestId("peso-media")).toHaveText("82,5");

  await page.getByLabel("Peso (kg)", { exact: true }).fill("83");
  await page.getByLabel("Fecha del peso", { exact: true }).fill(addDays(todayAR(), -1));
  await page.getByRole("button", { name: "Registrar peso" }).click();
  // Media de 83 (ayer) y 82,5 (hoy).
  await expect(page.getByTestId("peso-media")).toHaveText("82,8");
  await expect(page.getByTestId("grafico-peso")).toBeVisible();

  await page.getByLabel("Medida", { exact: true }).selectOption("cintura");
  await page.getByLabel("Valor (cm o %)", { exact: true }).fill("90,5");
  await page.getByRole("button", { name: "Registrar medida" }).click();
  await expect(page.getByRole("region", { name: "Medidas", exact: true })).toContainText("90,5 cm");

  const registros = page.getByRole("region", { name: "Registros de peso" });
  await registros.getByRole("listitem").filter({ hasText: "83 kg" }).getByRole("button", { name: /Borrar el peso/ }).click();
  await registros.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page.getByTestId("peso-media")).toHaveText("82,5");
  await expect(registros.getByText("83 kg")).toHaveCount(0);
});

test("alimentos propios: crear, sumar porción y otro nombre, editar y encontrarlo", async ({ page }) => {
  await page.goto("/ajustes");
  await page.getByRole("link", { name: /Alimentos propios/ }).click();
  await page.getByRole("link", { name: "Nuevo alimento" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Yogur de la casa");
  await page.getByLabel("Calorías (kcal)").fill("60");
  await page.getByLabel("Proteína (g)").fill("4");
  await page.getByLabel("Carbohidratos (g)").fill("6");
  await page.getByLabel("Grasa (g)").fill("2,5");
  await page.getByLabel("Porción habitual en g (opcional)").fill("200");
  await page.getByRole("button", { name: "Crear alimento" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Yogur de la casa" })).toBeVisible();
  // El id no se conoce en el build: la barra de pestañas sale sin activa en el shell y la activa llega
  // con la página. Con una carga completa, Ajustes tiene que quedar marcada.
  await page.reload();
  await expect(
    page.getByRole("navigation", { name: "Secciones" }).getByRole("link", { name: "Ajustes", exact: true }),
  ).toHaveAttribute("aria-current", "page");

  await page.getByLabel("Nombre de la porción").fill("Pote");
  await page.getByLabel("Gramos de la porción").fill("190");
  await page.getByRole("button", { name: "Agregar porción" }).click();
  await expect(page.getByRole("region", { name: "Porciones" })).toContainText("Pote");

  await page.getByLabel("Otro nombre", { exact: true }).fill("postre");
  await page.getByRole("button", { name: "Agregar nombre" }).click();
  await expect(page.getByRole("region", { name: "Otros nombres" })).toContainText("postre");

  await page.getByLabel("Calorías (kcal)").fill("65");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Cambios guardados")).toBeVisible();

  await abrirHojaDeCarga(page, `/agregar?fecha=${DIA}&comida=cena`);
  await page.getByLabel("Buscar alimento").fill("postre");
  await expect(page.getByRole("link", { name: /Yogur de la casa/ })).toContainText("65 kcal/100 g");
});

test("detalle de entrada: cambiar los gramos y cambiar el alimento", async ({ page }) => {
  await abrirHojaDeCarga(page, `/agregar?fecha=${DIA}&comida=cena`);
  await page.getByLabel("Buscar alimento").fill("banana");
  await page.getByRole("link", { name: /Banana/ }).click();
  await page.getByLabel("Gramos").fill("100");
  await page.getByRole("button", { name: "Agregar", exact: true }).click();
  await expect(page).toHaveURL(enDia(DIA));

  const cena = page.getByTestId("comida-cena");
  await cena.getByRole("link", { name: /Banana/ }).click();
  await page.getByLabel("Gramos").fill("120");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page).toHaveURL(enDia(DIA));
  await expect(cena.getByText("120 g")).toBeVisible();

  await cena.getByRole("link", { name: /Banana/ }).click();
  await page.getByRole("link", { name: "Cambiar alimento" }).click();
  await expect(page.getByText("En lugar de Banana")).toBeVisible();
  await page.getByLabel("Buscar alimento").fill("yogur");
  await page.getByRole("link", { name: /Yogur de la casa/ }).click();
  // getByRole y no getByLabel: dentro de (hoja), /entrada sigue escondida en el DOM con sus gramos (120).
  // getByLabel la encontraba antes de que llegara la hoja nueva (falso positivo) o, después, encontraba dos.
  await expect(page.getByRole("textbox", { name: "Gramos" })).toHaveValue("120");
  await page.getByRole("button", { name: "Cambiar", exact: true }).click();
  await expect(page).toHaveURL(enDia(DIA));
  await expect(cena.getByText("Yogur de la casa")).toBeVisible();
  await expect(cena.getByText("Banana")).toHaveCount(0);
});

test("comidas guardadas: guardar, aplicar, renombrar y borrar", async ({ page }) => {
  await page.goto(`/?fecha=${DIA}`);
  await page.getByTestId("comida-cena").getByRole("link", { name: "Guardar como comida" }).click();
  await page.getByLabel("Nombre").fill("Cena liviana");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page).toHaveURL(enDia(DIA));

  await page.goto(`/agregar?fecha=${OTRO_DIA}&comida=almuerzo&vista=guardadas`);
  await page.getByRole("button", { name: "Agregar Cena liviana" }).click();
  await expect(page).toHaveURL(enDia(OTRO_DIA));
  await expect(page.getByTestId("comida-almuerzo").getByText("Yogur de la casa")).toBeVisible();

  await page.goto("/ajustes");
  await page.getByRole("link", { name: /Comidas guardadas/ }).click();
  await page.getByRole("link", { name: /Cena liviana/ }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Cena de prueba");
  await page.getByRole("button", { name: "Cambiar nombre" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Cena de prueba" })).toBeVisible();

  await page.getByRole("button", { name: "Borrar comida guardada" }).click();
  await page.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page).toHaveURL(/\/ajustes\/comidas$/);
  await expect(page.getByRole("link", { name: /Cena de prueba/ })).toHaveCount(0);
});

test("un alimento en uso no se borra; sin uso, sí", async ({ page }) => {
  await page.goto("/ajustes/alimentos");
  await page.getByRole("link", { name: /Yogur de la casa/ }).click();
  await expect(page.getByText("Está en 2 entradas del diario. Para borrarlo, primero sacalo de ahí.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Borrar alimento" })).toHaveCount(0);

  // Borrar las dos entradas, en dos pasos, desde el detalle.
  for (const fecha of [DIA, OTRO_DIA]) {
    await page.goto(`/?fecha=${fecha}`);
    await page.getByRole("link", { name: /Yogur de la casa/ }).click();
    await page.getByRole("button", { name: "Borrar", exact: true }).click();
    await page.getByRole("button", { name: "Sí, borrar" }).click();
    await expect(page).toHaveURL(enDia(fecha));
    await expect(page.getByRole("link", { name: /Yogur de la casa/ })).toHaveCount(0);
  }

  await page.goto("/ajustes/alimentos");
  await page.getByRole("link", { name: /Yogur de la casa/ }).click();
  await page.getByRole("button", { name: "Borrar alimento" }).click();
  await page.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page).toHaveURL(/\/ajustes\/alimentos$/);
  await expect(page.getByRole("link", { name: /Yogur de la casa/ })).toHaveCount(0);
});
