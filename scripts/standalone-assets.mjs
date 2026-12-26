// output: "standalone" no copia los assets estáticos ni public/ (guía de output de Next 16).
// Lo usa el E2E de producción; el Dockerfile hace lo mismo con COPY.
import { cpSync, existsSync, readdirSync } from "node:fs";

// La base real nunca tiene que llegar al standalone (turbopackIgnore en src/db/client.ts).
if (existsSync(".next/standalone/data")) {
  console.error("El build copió data/ a .next/standalone: revisar las rutas armadas con process.cwd().");
  process.exit(1);
}
// Tampoco un .env: Next copia .env y .env.production al standalone si existen en la raíz.
if (readdirSync(".next/standalone").some((name) => name.startsWith(".env"))) {
  console.error("El build copió un .env* a .next/standalone: la configuración no va en archivos del repo.");
  process.exit(1);
}

cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
if (existsSync("public")) cpSync("public", ".next/standalone/public", { recursive: true });
console.log("Assets copiados a .next/standalone");
