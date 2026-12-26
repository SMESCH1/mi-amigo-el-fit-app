import { expect, test } from "@playwright/test";

// Después de circuito-diario.spec.ts (los specs van en orden alfabético): hombre, 178 cm, 82,5 kg hoy, objetivo "bajar
// suave" y metas de 2.000 kcal. El worker falso pregunta el ritmo al primer mensaje y, al segundo, propone la
// calculadora para "bajar" (src/llm/fake-provider.ts). Las kcal dependen de la edad, que cambia con la fecha en que
// corre la suite: el test las lee de la tarjeta. El IMC y el agua solo dependen del peso y la altura.
test("el asistente arma una propuesta con Claude, Guardar la deja en Metas y Hoy la usa", async ({ page }) => {
  await page.goto("/metas");
  await page.getByRole("link", { name: "Armar mis metas con Claude" }).click();
  await expect(page).toHaveURL(/\/asistente-metas$/);
  await expect(page.getByText("No reemplaza a un profesional de la salud.")).toBeVisible();
  // 82,5 kg y 178 cm: IMC 26, sobrepeso.
  await expect(page.getByTestId("imc")).toHaveText("26");
  await expect(page.getByText("Sobrepeso · categorías de la OMS")).toBeVisible();

  // La primera pregunta es del código; las respuestas rápidas mandan un mensaje cada una.
  await expect(page.getByText("¿Qué buscás con tus metas?")).toBeVisible();
  const estado = page.getByTestId("estado-charla");
  await expect(estado).toHaveRole("status");
  await page.getByRole("button", { name: "Bajar de peso" }).click();
  // Mientras tanto, "Claude está pensando…" en el role="status", que queda montado entre estados, y la hoja se refresca
  // sola cada 2 segundos. El worker falso responde enseguida: si la respuesta llegó antes que la pantalla, no se exige.
  const pensando = await expect(estado)
    .toHaveText("Claude está pensando…", { timeout: 3_000 })
    .then(() => true, () => false);
  if (!pensando) test.info().annotations.push({ type: "nota", description: "la respuesta llegó antes de ver «Claude está pensando…»" });
  await page.getByRole("button", { name: "Tranqui" }).click();
  // Al mandar, el botón tocado se desmonta y el foco queda en el estado, no en body. La respuesta llega con el
  // próximo refresco, 2 segundos después.
  await expect(page.getByRole("button", { name: "Tranqui" })).toBeHidden();
  await expect(estado).toBeFocused();

  const propuesta = page.getByTestId("propuesta");
  await expect(propuesta.getByText("Propuesta · Bajar")).toBeVisible();
  // 35 ml por kg: 2.888 ml con 82,5 kg.
  await expect(propuesta.getByTestId("propuesta-agua")).toHaveText("2.888 ml");
  const kcal = ((await propuesta.getByTestId("propuesta-kcal").textContent()) ?? "").replace(/\D/g, "");
  expect(Number(kcal)).toBeGreaterThan(2000);

  // Nada se guarda sin el botón.
  await propuesta.getByRole("button", { name: "Guardar estas metas" }).click();
  await expect(propuesta.getByText("Son tus metas desde hoy.")).toBeVisible();
  // El lector de pantalla lo oye por el estado, y el foco va a la confirmación.
  await expect(estado).toHaveText("Son tus metas desde hoy.");
  await expect(propuesta.getByText("Son tus metas desde hoy.")).toBeFocused();

  // Navegación del cliente: con Activity, Metas vuelve con su estado y tiene que tomar las metas y el objetivo nuevos.
  await propuesta.getByRole("link", { name: "Ver en Metas" }).click();
  await expect(page).toHaveURL(/\/metas$/);
  await expect(page.getByRole("textbox", { name: "Calorías (kcal)" })).toHaveValue(kcal);
  await expect(page.getByRole("textbox", { name: "Agua (ml)" })).toHaveValue("2888");
  await expect(page.getByRole("combobox", { name: "Objetivo" })).toHaveValue("bajar");

  await page.goto("/");
  await expect(page.getByTestId("agua-total")).toHaveText(/ de 2\.888 ml$/);
  await expect(page.getByText(new RegExp(`de ${Number(kcal).toLocaleString("es-AR")} kcal$`))).toBeAttached();
});
