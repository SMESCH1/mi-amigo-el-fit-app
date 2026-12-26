import { expect, test } from "@playwright/test";
import { esperarHidratacion } from "./hidratacion";

// Plan 10: sinónimos, errores de tipeo, coincidencia parcial y la etiqueta de la USDA, con los alimentos de
// e2e/seed.ts. Solo busca, no carga nada: lo que ven los specs de después no cambia.
const HOJA = "/agregar?fecha=2026-03-11&comida=almuerzo";
const PARCIAL = "No encontré nada con todas las palabras. Estos tienen algunas.";
const PARECIDOS = /Parecidos:/;

test("la búsqueda tolera sinónimos, errores de tipeo y palabras de más", async ({ page }) => {
  await page.goto(HOJA);
  const buscar = page.getByRole("searchbox", { name: "Buscar alimento" });
  // Carga completa: antes de escribir, que React hidrate el buscador (README de los planes, E2E).
  await esperarHidratacion(buscar);

  // Sinónimo: "cocido" encuentra "hervido".
  await buscar.fill("arroz cocido");
  await expect(page.getByRole("link", { name: /Arroz blanco hervido/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Arroz integral hervido/ })).toBeVisible();

  // Error de tipeo: aparece la banana, con el aviso de que no es lo que se escribió (H21).
  await buscar.fill("bannana");
  await expect(page.getByRole("link", { name: /Banana/ })).toBeVisible();
  await expect(page.getByText("No encontré «bannana». Parecidos:")).toBeVisible();

  // Bien escrito, sin el aviso.
  await buscar.fill("banana");
  await expect(page.getByRole("link", { name: /Banana/ })).toBeVisible();
  await expect(page.getByText(PARECIDOS)).toHaveCount(0);

  // El nombre de otro país encuentra el de acá, y la fuente se ve en la lista.
  await buscar.fill("aguacate");
  const palta = page.getByRole("link", { name: /Palta, cruda/ });
  await expect(palta).toBeVisible();
  await expect(palta).toContainText("USDA");

  // Ninguno tiene "tuco": aparecen los que tienen la mitad de las palabras, con el aviso.
  await buscar.fill("arroz con tuco");
  await expect(page.getByText(PARCIAL)).toBeVisible();
  await expect(page.getByRole("link", { name: /Arroz blanco hervido/ })).toBeVisible();
  await expect(page.getByText(PARECIDOS)).toHaveCount(0);

  // Con todas las palabras, sin aviso.
  await buscar.fill("arroz blanco");
  await expect(page.getByRole("link", { name: /Arroz blanco hervido/ })).toBeVisible();
  await expect(page.getByText(PARCIAL)).toHaveCount(0);
});

test("Ajustes cita a la USDA en Datos", async ({ page }) => {
  await page.goto("/ajustes");
  await expect(page.getByText(/Agricultural Research Service\. FoodData Central/)).toBeVisible();
});
