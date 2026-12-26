// Worker del texto libre (plan 5). En el servidor corre en su contenedor (compose.yaml, servicio worker).
// En los E2E corre con LLM_PROVIDER=fake y NODE_ENV=test.
import { existsSync } from "node:fs";
import { createDb } from "@/db/client";
import { ClaudeCliProvider, DEFAULT_CLAUDE_PATH, installedClaudeVersion, versionIsSupported } from "@/llm/claude-cli";
import { FakeProvider } from "@/llm/fake-provider";
import { labelsDirFor } from "@/llm/label-images";
import { createWebPushSender, loadPushConfig } from "@/push/web-push-sender";
import { loadWorkerConfig } from "@/worker/config";
import { defaultHeartbeatPath } from "@/worker/heartbeat";
import { runWorker, type PingStatus } from "@/worker/run";

// El mismo valor que lee loadWorkerConfig (con trim): así se lo saca de cualquier mensaje.
const token = process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim();
const scrub = (text: string) => (token ? text.split(token).join("<token>") : text);

async function main() {
  const config = loadWorkerConfig();
  // Claves VAPID (ADR-0007): sin ninguna, los avisos quedan apagados y el resto anda. Una mal cargada no deja arrancar.
  const pushConfig = loadPushConfig();
  const push = pushConfig ? createWebPushSender(pushConfig) : null;
  // El mismo PATH para el control de versión y para el proveedor: si no, el control podría mirar otro claude.
  const claudePath = DEFAULT_CLAUDE_PATH;
  let claudeVersion: string | null = null;
  if (config.provider === "claude") {
    const version = installedClaudeVersion(config.claudeBin, claudePath);
    if (!version || !versionIsSupported(version)) throw new Error(`claude ${version?.join(".") ?? "no instalado"}: hace falta 2.1.274 o más`);
    claudeVersion = version.join(".");
  }
  // Solo la app migra: el worker abre la base ya migrada. Si no existe, createDb crearía una vacía sin tablas.
  if (!existsSync(config.databasePath)) throw new Error("no existe la base: la crea la app al arrancar");
  const { db } = createDb(config.databasePath, { runMigrations: false });
  const provider =
    config.provider === "fake"
      ? // Los E2E tienen que ver "Leyendo la etiqueta…" (plan 7): el falso tarda 1,5 s con una foto.
        new FakeProvider({ labelDelayMs: 1500 })
      : new ClaudeCliProvider({ token: config.token ?? "", model: config.model, bin: config.claudeBin, path: claudePath });
  const ping = async (status: PingStatus) => {
    if (!config.hcPingUrl) return;
    try {
      const res = await fetch(`${config.hcPingUrl.replace(/\/$/, "")}${status === "fail" ? "/fail" : ""}`, { signal: AbortSignal.timeout(10_000) });
      await res.body?.cancel();
      if (!res.ok) console.warn(`ping de Healthchecks (${status}): HTTP ${res.status}`); // nunca la URL
    } catch (err) {
      console.warn(`ping de Healthchecks (${status}): ${err instanceof Error ? err.name : "error"}`); // nunca la URL
    }
  };
  if (!config.hcPingUrl) console.warn("sin HC_PING_URL: el worker no avisa a Healthchecks");
  const controller = new AbortController();
  process.on("SIGTERM", () => controller.abort());
  process.on("SIGINT", () => controller.abort());
  console.log(`worker listo (${provider.name}${config.provider === "claude" ? `, ${config.model}, claude ${claudeVersion}` : ""})`);
  console.log(push ? "avisos: activos" : "avisos: apagados (faltan VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY en worker.env)");
  if (!config.scheduler) console.warn("tareas programadas apagadas (WORKER_SCHEDULER=off, solo en tests)");
  await runWorker({
    db,
    provider,
    push,
    scheduler: config.scheduler,
    ping,
    log: (message) => console.log(message),
    health: { failing: false },
    scrub,
    // Al lado de la base, como el latido: /data/etiquetas en el servidor, la misma carpeta en la que escribe la app.
    labelsDir: labelsDirFor(config.databasePath),
    heartbeatPath: defaultHeartbeatPath(),
    pollMs: config.pollMs,
    info: { provider: provider.name, model: config.provider === "claude" ? config.model : null, claudeVersion, tokenIssued: config.tokenIssued },
    signal: controller.signal,
  });
}

main().catch((err: unknown) => {
  console.error(`el worker no pudo seguir: ${scrub(err instanceof Error ? err.message : String(err))}`);
  process.exit(1);
});
