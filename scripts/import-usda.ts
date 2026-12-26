import "./load-env";
import { getDb } from "@/db/client";
import { USDA_ATTRIBUTION } from "@/foods/usda/data";
import { importUsda } from "@/foods/usda/import";

/** Plan 10: carga `data-src/usda/usda-curado.json` en la base (DATABASE_PATH). Idempotente. */
const summary = importUsda(getDb());
console.log(`USDA: ${summary.created} nuevos, ${summary.updated} actualizados (${summary.total} en el archivo).`);
console.log(`Datos: ${USDA_ATTRIBUTION} Dominio público (CC0 1.0).`);
