import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = 3102;
const LOGIN = "e2e@example.com";
/** Base propia, fuera del repo. e2e/seed.ts la borra y la vuelve a crear en cada corrida. */
const DATABASE_PATH = path.join(os.tmpdir(), "mi-amigo-el-fit-e2e-prod", "fit.db");

/**
 * Clave pública VAPID de prueba (plan 6): un punto P-256 válido, sin su privada (se descartó al generarla). Con ella,
 * Ajustes muestra la sección Avisos. El push real no se prueba en WebKit headless.
 */
const E2E_VAPID_PUBLIC_KEY = "BOeEA4I5XjoHUXCxxEzlUVyE1kFFakGIp7CK-JPC1mxX4N9U-ZwBIjUpml23mIOHz1Fag3XOQA-t41EaBgqyydA";

/**
 * E2E contra el build de producción: next build + server.js del standalone.
 * El navegador manda el header de Tailscale en cada request, como lo hace tailscale serve.
 * Corre todos los specs de e2e/: es el control antes de cada deploy.
 */
export default defineConfig({
  testDir: "./e2e",
  // Propio: Playwright vacía su outputDir al empezar, y el E2E de desarrollo usa test-results/.
  outputDir: "test-results-prod",
  // Los specs que miran el disco (las fotos de las etiquetas, al lado de la base) la leen de testInfo.config.metadata.
  metadata: { databasePath: DATABASE_PATH },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    extraHTTPHeaders: { "Tailscale-User-Login": LOGIN },
    trace: "retain-on-failure",
  },
  projects: [{ name: "iphone-produccion", use: { ...devices["iPhone 15"] } }],
  webServer: [
    {
      command:
        "npx tsx e2e/seed.ts && npm run build && node scripts/standalone-assets.mjs && node .next/standalone/server.js",
      // Sin el header responde 403, y Playwright toma un 403 como "listo".
      url: `http://127.0.0.1:${PORT}/manifest.webmanifest`,
      reuseExistingServer: false,
      timeout: 600_000,
      stdout: "ignore",
      stderr: "pipe",
      env: {
        PORT: String(PORT),
        HOSTNAME: "127.0.0.1",
        DATABASE_PATH,
        // server.js hace chdir a .next/standalone: las migraciones se buscan con ruta absoluta.
        MIGRATIONS_DIR: path.join(__dirname, "drizzle"),
        ALLOWED_TAILSCALE_LOGIN: LOGIN,
        // Presente a propósito: con NODE_ENV=production el proxy la tiene que ignorar (test "sin el header").
        DEV_TAILSCALE_LOGIN: LOGIN,
        DEPLOYMENT_ID: "e2e",
        VAPID_PUBLIC_KEY: E2E_VAPID_PUBLIC_KEY,
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
    {
      // El worker con el proveedor falso, sobre la misma base (decisión 11).
      command: "npx tsx scripts/worker.ts",
      wait: { stdout: /worker listo/ },
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: "pipe",
      stderr: "pipe",
      // WORKER_SCHEDULER=off: sin tareas programadas, nada de los E2E depende de la hora en que corren (plan 6).
      env: { DATABASE_PATH, LLM_PROVIDER: "fake", NODE_ENV: "test", WORKER_POLL_MS: "300", WORKER_SCHEDULER: "off" },
    },
  ],
});
