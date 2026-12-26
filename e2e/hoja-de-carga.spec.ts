import { expect, test } from "@playwright/test";

// Bug reportado por el usuario (2026-11-11): después de cargar "huevo" en el desayuno, al abrir la hoja
// de carga del almuerzo el buscador seguía con "huevo" escrito.
test("la búsqueda arranca vacía cada vez que se abre la hoja de carga", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("comida-desayuno").getByRole("link", { name: "Agregar a desayuno", exact: true }).click();
  await page.getByLabel("Buscar alimento").fill("banana");
  await page.getByRole("link", { name: /Banana/ }).click();
  await page.getByLabel("Gramos").fill("100");
  await page.getByRole("button", { name: "Agregar" }).click();
  await expect(page.getByTestId("comida-desayuno").getByText("Banana")).toBeVisible();

  await page.getByTestId("comida-almuerzo").getByRole("link", { name: "Agregar a almuerzo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Almuerzo" })).toBeVisible();
  await expect(page.getByLabel("Buscar alimento")).toHaveValue("");

  // También al volver a la misma comida.
  await page.goto("/");
  await page.getByTestId("comida-desayuno").getByRole("link", { name: "Agregar a desayuno", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Desayuno" })).toBeVisible();
  await expect(page.getByLabel("Buscar alimento")).toHaveValue("");
});
