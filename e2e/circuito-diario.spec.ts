import { expect, test } from "@playwright/test";

// Los tests comparten la base que arma e2e/seed.ts y van en orden: cada uno parte de lo que dejó el anterior.
test.describe.configure({ mode: "serial" });

test("un día sin metas pide definirlas", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Definí tus metas" })).toBeVisible();
});

test("perfil y metas", async ({ page }) => {
  await page.goto("/metas");
  await page.getByLabel("Hombre").check();
  await page.getByLabel("Fecha de nacimiento").fill("1990-05-20");
  await page.getByLabel("Altura (cm)").fill("178");
  await page.getByLabel("Actividad").selectOption("moderada");
  await page.getByLabel("Objetivo").selectOption("bajar_suave");
  await page.getByLabel("Peso de hoy (kg)").fill("82,5");
  await page.getByRole("button", { name: "Guardar perfil" }).click();
  await expect(page.getByRole("heading", { name: "Metas sugeridas" })).toBeVisible();

  await page.getByLabel("Calorías (kcal)").fill("2000");
  await page.getByLabel("Proteína (g)").fill("150");
  await page.getByLabel("Carbohidratos (g)").fill("200");
  await page.getByLabel("Grasa (g)").fill("60");
  await page.getByLabel("Agua (ml)").fill("2500");
  await page.getByRole("button", { name: "Guardar metas" }).click();
  await expect(page.getByText("Metas guardadas")).toBeVisible();

  await page.goto("/");
  await expect(page.getByTestId("te-quedan")).toHaveText("2.000");
});

test("buscar arroz y cargar 150 g en el almuerzo", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("comida-almuerzo").getByRole("link", { name: "Agregar a almuerzo", exact: true }).click();
  await page.getByLabel("Buscar alimento").fill("arroz");
  await page.getByRole("link", { name: /Arroz blanco hervido/ }).click();

  await page.getByLabel("Gramos").fill("150");
  await expect(page.getByTestId("preview-kcal")).toHaveText("195");
  await page.getByRole("button", { name: "Agregar" }).click();

  await expect(page).toHaveURL(/\/\?fecha=\d{4}-\d{2}-\d{2}$/);
  const almuerzo = page.getByTestId("comida-almuerzo");
  await expect(almuerzo.getByText("Arroz blanco hervido")).toBeVisible();
  await expect(almuerzo.getByText("150 g")).toBeVisible();
  await expect(page.getByTestId("te-quedan")).toHaveText("1.805");
});

test("agua: +250 suma y Deshacer lo saca", async ({ page }) => {
  await page.goto("/");
  const total = page.getByTestId("agua-total");
  await expect(total).toHaveText("0 de 2.500 ml");
  await page.getByRole("button", { name: "+250 ml" }).click();
  await expect(total).toHaveText("250 de 2.500 ml");
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(total).toHaveText("0 de 2.500 ml");
});

test("copiar el desayuno de ayer", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("comida-merienda").getByRole("link", { name: "Agregar a merienda", exact: true }).click();
  await page.getByRole("button", { name: "Copiar merienda de ayer" }).click();
  await expect(page.getByText("No hay nada en merienda de ayer")).toBeVisible();

  await page.goto("/");
  await page.getByTestId("comida-desayuno").getByRole("link", { name: "Agregar a desayuno", exact: true }).click();
  await page.getByRole("button", { name: "Copiar desayuno de ayer" }).click();
  await expect(page).toHaveURL(/\/\?fecha=/);
  await expect(page.getByTestId("comida-desayuno").getByText("Avena arrollada")).toBeVisible();
});
