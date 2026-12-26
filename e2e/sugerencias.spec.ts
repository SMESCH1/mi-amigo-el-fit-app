import { expect, test } from "@playwright/test";

// Después de circuito-diario.spec.ts: hoy tiene metas de 2.000 kcal y quedan kcal. El worker falso arma dos opciones
// con los dos alimentos más usados (100 y 150 g), y el código calcula los totales.
test("¿Qué como? arma opciones y Cargar suma la elegida a la comida sugerida", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "¿Qué como?" }).click();
  const card = page.getByTestId("sugerencias");
  // Mientras tanto dice "Buscando opciones…". Hoy se refresca sola cada 5 segundos.
  // Cada "Cargar" se nombra con el título de su opción: "Cargar Algo liviano".
  const cargar = card.getByRole("button", { name: "Cargar Algo liviano" });
  await expect(cargar).toBeVisible();
  await expect(card.getByText(/kcal · .* g de proteína/).first()).toBeVisible();
  await expect(card.getByRole("status")).toHaveText("Listas 2 opciones");

  const comida = await card.getAttribute("data-comida");
  const items = await card.getByTestId("opcion-0").getByTestId("opcion-item").count();
  const entradas = page.getByTestId(`comida-${comida}`).locator('a[href^="/entrada/"]');
  const antes = await entradas.count();

  await cargar.click();
  await expect(card).toHaveCount(0);
  await expect(entradas).toHaveCount(antes + items);
  // Se puede volver a pedir: la sugerencia anterior se borró al cargar.
  const pedir = page.getByRole("button", { name: "¿Qué como?" });
  await expect(pedir).toBeVisible();

  // Descartar unas opciones nuevas devuelve el foco a "¿Qué como?".
  await pedir.click();
  await expect(card.getByRole("button", { name: /^Cargar / }).first()).toBeVisible();
  await card.getByRole("button", { name: "Descartar" }).click();
  await expect(card).toHaveCount(0);
  await expect(pedir).toBeFocused();
});
