import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = 3101;
const LOGIN = "e2e@example.com";
/** Base propia de los E2E, fuera del repo. e2e/seed.ts la borra y la vuelve a crear en cada corrida. */
const DATABASE_PATH = path.join(os.tmpdir(), "mi-amigo-el-fit-e2e", "fit.db");
/** Clave pública VAPID de prueba (plan 6), sin su privada. Ver playwright.prod.config.ts. */
const E2E_VAPID_PUBLIC_KEY = "BOeEA4I5XjoHUXCxxEzlUVyE1kFFakGIp7CK-JPC1mxX4N9U-ZwBIjUpml23mIOHz1Fag3XOQA-t41EaBgqyydA";

export default defineConfig({
  testDir: "./e2e",
  // produccion.spec.ts necesita el build de producción sin DEV_TAILSCALE_LOGIN: npm run e2e:prod.
  testIgnore: ["produccion.spec.ts"],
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
    trace: "retain-on-failure",
  },
  projects: [{ name: "iphone", use: { ...devices["iPhone 15"] } }],
  webServer: [
    {
      // El seed corre antes de levantar el servidor: así nadie tiene la base abierta cuando se borra.
      command: `npx tsx e2e/seed.ts && node scripts/copy-zxing-wasm.mjs && npx next dev --port ${PORT} --hostname 127.0.0.1`,
      url: `http://127.0.0.1:${PORT}/manifest.webmanifest`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: "ignore",
      stderr: "pipe",
      env: {
        DATABASE_PATH,
        ALLOWED_TAILSCALE_LOGIN: LOGIN,
        // next dev corre con NODE_ENV=development: el proxy y requireUser() toman este login sin header.
        DEV_TAILSCALE_LOGIN: LOGIN,
        NEXT_TELEMETRY_DISABLED: "1",
        VAPID_PUBLIC_KEY: E2E_VAPID_PUBLIC_KEY,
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
