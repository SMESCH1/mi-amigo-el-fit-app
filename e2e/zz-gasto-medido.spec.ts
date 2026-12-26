import { expect, test, type TestInfo } from "@playwright/test";
import { eq } from "drizzle-orm";
import { logWeight } from "../src/body/service";
import { createDb } from "../src/db/client";
import { foods } from "../src/db/schema";
import { addEntry } from "../src/diary/entries";
import { addDays, todayAR } from "../src/lib/dates";
import { esperarHidratacion } from "./hidratacion";

// Va último (los specs corren en orden alfabético): carga 6 semanas de pesajes y 4 de comidas, y eso cambiaría el gasto
// que usan el asistente y las metas de los specs de antes. No es un spec temporal, a diferencia de otros con prefijo zz-.
// El perfil es el de circuito-diario.spec.ts (hombre de 1990, 178 cm, actividad moderada, 82,5 kg hoy), con el objetivo
// "bajar" que deja metas-con-claude.spec.ts. Fórmula: unas 2.730 kcal. Con el peso estable y unas 2.400 kcal por día, el
// gasto medido da unas 2.400: más de 150 de diferencia.

/**
 * La historia va directo a la base de esta corrida, con las funciones de la app, como e2e/seed.ts: cargar 42 pesajes y
 * 28 comidas desde la pantalla tardaría minutos. El servidor y el worker tienen la base abierta: WAL y busy_timeout.
 */
function cargarHistoria(testInfo: TestInfo) {
  const databasePath = testInfo.config.metadata.databasePath as string | undefined;
  if (!databasePath) throw new Error("Falta metadata.databasePath en la configuración de Playwright");
  const { db, sqlite } = createDb(databasePath, { runMigrations: false });
  try {
    const avena = db.select().from(foods).where(eq(foods.name, "Avena arrollada")).get();
    if (!avena) throw new Error("Falta la avena de e2e/seed.ts");
    const today = todayAR();
    for (let daysAgo = 42; daysAgo >= 0; daysAgo--) {
      const date = addDays(today, -daysAgo);
      logWeight(db, date, 82.5);
      // 380 kcal por 100 g: 632 g son 2.401,6 kcal.
      if (daysAgo >= 1 && daysAgo <= 28) addEntry(db, { date, meal: "almuerzo", foodId: avena.id, grams: 632 });
    }
  } finally {
    sqlite.close();
  }
}

test("el gasto medido: qué falta, la estimación, Usar este gasto, Metas y el asistente", async ({ page }, testInfo) => {
  // Sin historia, dice qué falta.
  await page.goto("/progreso");
  const tarjeta = page.getByRole("region", { name: "Gasto estimado · últimas 4 semanas" });
  await expect(tarjeta.getByText("Todavía no hay datos para estimarlo.")).toBeVisible();
  await expect(tarjeta.getByTestId("gasto-faltan")).toHaveText(/^Si te pesás y cargás todo lo que comés, faltan \d+ días?\.$/);

  cargarHistoria(testInfo);
  // Metas abierta antes del botón (H34): con Activity queda montada y escondida mientras se usa Progreso.
  await page.goto("/metas");
  const calorias = page.getByRole("textbox", { name: "Calorías (kcal)" });
  await esperarHidratacion(calorias);
  const antes = await calorias.inputValue();
  // Una marca en el DOM: si al volver sigue, Metas no se montó de nuevo y la vuelta prueba Activity.
  await calorias.evaluate((el) => el.setAttribute("data-e2e-montada", "antes"));
  const secciones = page.getByRole("navigation", { name: "Secciones" });
  await secciones.getByRole("link", { name: "Progreso", exact: true }).click();
  await expect(page).toHaveURL(/\/progreso$/);

  // Unas 2.400 kcal: las 28 comidas de avena y lo que dejaron los otros specs en esos días.
  const gasto = tarjeta.getByTestId("gasto-estimado");
  await expect(gasto).toHaveText(/^2\.4\d\d$/);
  const medido = (await gasto.textContent()) ?? "";
  await expect(tarjeta.getByText(/^Fórmula: 2\.\d{3} kcal · confianza alta$/)).toBeVisible();
  await expect(tarjeta.getByText(/^Tu gasto da \d+ kcal menos que la fórmula\./)).toBeVisible();

  // "Bajar" (−20 %) sobre el gasto medido: unas 1.920 kcal. Nada cambia sin el botón.
  const kcal = ((await tarjeta.getByTestId("gasto-propuesta-kcal").textContent()) ?? "").replace(/\D/g, "");
  expect(Number(kcal)).toBeGreaterThan(1850);
  expect(kcal).not.toBe(antes);
  const boton = tarjeta.getByRole("button", { name: "Usar este gasto" });
  await esperarHidratacion(boton);
  await boton.click();
  const alDia = tarjeta.getByTestId("gasto-al-dia");
  await expect(alDia).toHaveText(/^Tus metas ya usan este gasto\./);
  await expect(alDia).toBeFocused();
  await expect(alDia.getByRole("link", { name: "Ver en Metas" })).toBeVisible();

  // Vuelta a Metas por las pestañas, sin recargar: Metas vuelve escondida con su estado (Activity) y tiene que tomar
  // las metas nuevas.
  await secciones.getByRole("link", { name: "Ajustes", exact: true }).click();
  await expect(page).toHaveURL(/\/ajustes$/);
  await page.getByRole("link", { name: "Perfil y metas" }).click();
  await expect(page).toHaveURL(/\/metas$/);
  await expect(calorias).toHaveValue(kcal);
  await expect(calorias).toHaveAttribute("data-e2e-montada", "antes");
  await expect(page.getByText(`Con tu peso y lo que registraste, tu gasto da ${medido} kcal`, { exact: false })).toBeVisible();

  // El asistente usa el gasto medido y lo dice.
  await page.goto("/asistente-metas");
  await expect(page.getByTestId("gasto-diario")).toHaveText(`${medido} kcal`);
  await expect(page.getByText(/^Con tu registro de 28 días · fórmula 2\.\d{3} kcal$/)).toBeVisible();
});
