import { expect, test } from "@playwright/test";

// WebKit headless no es una PWA instalada: Ajustes pide instalarla. El push real no se prueba acá. Lo cubren
// src/push y src/worker/scheduler.test.ts con una web-push simulada, y el iPhone.
test.describe.configure({ mode: "serial" });

test("fuera de la app instalada, Ajustes pide instalarla para recibir avisos", async ({ page }) => {
  await page.goto("/ajustes");
  await expect(page.getByText("Instalá la app en la pantalla de inicio para recibir avisos.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Activar avisos en este iPhone" })).toHaveCount(0);
});

test("los interruptores de los avisos guardan lo elegido", async ({ page }) => {
  await page.goto("/ajustes");
  const peso = page.getByRole("switch", { name: /Pesarse/ });
  await expect(peso).not.toBeChecked();
  await expect(page.getByRole("switch", { name: /Almuerzo sin registrar/ })).toBeChecked();

  // Prender: se guarda en el servidor, así que después de recargar sigue prendido.
  let saved = page.waitForResponse((res) => res.request().method() === "POST");
  await peso.click();
  await saved;
  await expect(peso).toBeChecked();
  await page.reload();
  await expect(page.getByRole("switch", { name: /Pesarse/ })).toBeChecked();

  // Y volver a apagarlo, para dejarlo como estaba.
  saved = page.waitForResponse((res) => res.request().method() === "POST");
  await page.getByRole("switch", { name: /Pesarse/ }).click();
  await saved;
  await page.reload();
  await expect(page.getByRole("switch", { name: /Pesarse/ })).not.toBeChecked();
});

test("/sw.js se sirve como JavaScript y solo maneja push y notificationclick", async ({ request }) => {
  const res = await request.get("/sw.js");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("javascript");
  const body = await res.text();
  expect(body).toContain('addEventListener("push"');
  expect(body).toContain('addEventListener("notificationclick"');
  expect(body).not.toContain('addEventListener("fetch"');
});
