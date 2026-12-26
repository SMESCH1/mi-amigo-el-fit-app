import "./load-env";
import { getDb } from "@/db/client";
import { importArgenfoods } from "@/foods/argenfoods/import";

async function main() {
  const summary = await importArgenfoods(getDb());
  console.log(`ARGENFOODS: ${summary.created} nuevos, ${summary.updated} actualizados.`);
  console.log(
    `Con un macro deducido de las kcal: ${summary.imputed}. Con kcal calculadas: ${summary.kcalComputed}. Con macros en 0: ${summary.zeroed}.`,
  );
  console.log(`Descartados: ${summary.skipped.length}`);
  for (const s of summary.skipped) console.log(`  ${s.sourceRef}  ${s.name}  (${s.reason})`);
  console.log(
    "Datos: Tabla de Composición de Alimentos ARGENFOODS, Universidad Nacional de Luján, https://www.argenfood.unlu.edu.ar/",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
