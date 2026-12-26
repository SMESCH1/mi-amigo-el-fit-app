import { rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDb } from "@/db/client";
import { offCache } from "@/db/schema";
import { addEntry } from "@/diary/entries";
import { createFood } from "@/foods/repo";
import { addDays, todayAR } from "@/lib/dates";
import { saveWeeklySummary } from "@/summary/weekly-stats";

/**
 * Base nueva para los E2E. Los alimentos son sintéticos, con valores redondos inventados:
 * no son datos de la UNLu (ADR-0004).
 */
const file = process.env.DATABASE_PATH;
if (!file) throw new Error("Falta DATABASE_PATH");
const dir = path.dirname(path.resolve(file));
// Borra la carpeta entera: solo una carpeta temporal de los E2E, nunca data/ ni /data.
if (path.dirname(dir) !== path.resolve(os.tmpdir()) || !path.basename(dir).startsWith("mi-amigo-el-fit-e2e")) {
  throw new Error(`e2e/seed.ts solo borra una carpeta mi-amigo-el-fit-e2e* dentro de ${os.tmpdir()}, no ${dir}`);
}
rmSync(dir, { recursive: true, force: true });

const { db, sqlite } = createDb(file);
createFood(db, { name: "Arroz blanco hervido", source: "custom", kcal: 130, proteinG: 2.5, carbsG: 28, fatG: 0.5, defaultServingG: 150 });
createFood(db, { name: "Arroz integral hervido", source: "custom", kcal: 120, proteinG: 2.6, carbsG: 25, fatG: 1 });
createFood(db, { name: "Banana", source: "custom", kcal: 90, proteinG: 1, carbsG: 22, fatG: 0.3 });
const avena = createFood(db, { name: "Avena arrollada", source: "custom", kcal: 380, proteinG: 13, carbsG: 60, fatG: 7 });
// Uno de la USDA (plan 10), también sintético: e2e/busqueda-tolerante.spec.ts lo busca como "aguacate".
createFood(db, { name: "Palta, cruda", source: "usda", sourceRef: "900001", kcal: 160, proteinG: 2, carbsG: 2, fatG: 15 });
// Plan 9 (H13): uno que no es propio, como los de ARGENFOODS, para aprender un nombre y borrarlo desde Ajustes > Nombres
// aprendidos (e2e/texto-libre.spec.ts). Sintético como los demás: ni el nombre ni los valores son de la UNLu.
createFood(db, { name: "Durazno de prueba", source: "argenfoods", sourceRef: "E2E-1", kcal: 50, proteinG: 1, carbsG: 11, fatG: 0.1 });

// Open Food Facts sin red: un producto (sintético) y un código que OFF no tiene. Ver e2e/codigo-de-barras.spec.ts.
db.insert(offCache)
  .values([
    {
      barcode: "7791234567898",
      found: true,
      rawJson: JSON.stringify({
        product_name: "Galletitas de prueba",
        brands: "Marca Prueba",
        nutriments: { "energy-kcal_100g": 450, proteins_100g: 7, carbohydrates_100g: 70, fat_100g: 15 },
      }),
    },
    { barcode: "7790000000003", found: false, rawJson: null },
  ])
  .run();

// Ayer: un desayuno para probar "Copiar desayuno de ayer".
addEntry(db, { date: addDays(todayAR(), -1), meal: "desayuno", foodId: avena.id, grams: 40 });

// Un resumen semanal ya hecho (plan 6): el worker de los E2E corre sin tareas programadas. Números inventados y
// redondos, como los alimentos. Ver e2e/resumen-semanal.spec.ts.
saveWeeklySummary(db, {
  stats: {
    weekStart: "2026-03-02",
    weekEnd: "2026-03-08",
    daysLogged: 5,
    kcal: { avg: 1950, goal: 2000 },
    daysOverGoal: 2,
    proteinG: { avg: 120, goal: 150 },
    waterMl: { avg: 2100, goal: 2500, days: 4 },
    weight: { first: 82.5, last: 82.1, change: -0.4, firstDate: "2026-03-02", lastDate: "2026-03-08" },
    unreviewed: 3,
  },
  text: "Registraste 5 de 7 días y el promedio quedó cerca de la meta. La proteína quedó en 120 g, debajo de los 150.",
});

sqlite.close();
console.log(`Base de los E2E lista en ${file}`);
