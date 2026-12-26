import { expect, test } from "@playwright/test";

// El resumen lo siembra e2e/seed.ts (semana del 2 al 8 de marzo de 2026): el worker de los E2E corre sin tareas
// programadas. La generación por hora la cubren src/worker/scheduler.test.ts y src/llm/weekly-summary.test.ts.
test("Progreso muestra Tu semana con los números del código y el texto de Claude", async ({ page }) => {
  await page.goto("/progreso");
  const semana = page.getByRole("region", { name: "Tu semana" });
  await expect(semana.getByText("Semana del lunes 2 de marzo al domingo 8 de marzo")).toBeVisible();
  await expect(semana.getByText("5 de 7 días con comidas registradas")).toBeVisible();
  await expect(semana.getByText("2 días por encima de la meta")).toBeVisible();
  await expect(semana.getByText("3 entradas sin revisar")).toBeVisible();
  await expect(semana.getByText(/^Registraste 5 de 7 días/)).toBeVisible();
});
