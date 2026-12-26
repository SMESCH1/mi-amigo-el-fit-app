import path from "node:path";
import { isIsoDate } from "@/lib/dates";

/** Cualquiera de estas cambiaría la credencial o el destino de las llamadas (ADR-0002). */
const FORBIDDEN = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE", "ANTHROPIC_BASE_URL"];
const MODEL = /^[A-Za-z0-9_.:[\]-]{1,80}$/;
export const DEFAULT_MODEL = "claude-sonnet-5-5"; // spec 6.3

export type WorkerConfig = {
  provider: "claude" | "fake";
  token: string | null;
  model: string;
  claudeBin: string;
  hcPingUrl: string | null;
  /** CLAUDE_TOKEN_EMITIDO: para avisar antes de que venza. */
  tokenIssued: string | null;
  pollMs: number;
  databasePath: string;
  /** Tareas programadas (ADR-0008). Solo los E2E las apagan, con WORKER_SCHEDULER=off y NODE_ENV=test. */
  scheduler: boolean;
};

type Env = Record<string, string | undefined>;

/** Lee y valida el entorno. Los errores nombran la variable, nunca su valor. */
export function loadWorkerConfig(env: Env = process.env): WorkerConfig {
  for (const name of FORBIDDEN) {
    if (env[name] !== undefined) throw new Error(`variable prohibida en el entorno del worker: ${name}`);
  }
  const provider = env.LLM_PROVIDER ?? "claude";
  if (provider !== "claude" && provider !== "fake") throw new Error("LLM_PROVIDER desconocido");
  if (provider === "fake" && env.NODE_ENV !== "test") throw new Error("LLM_PROVIDER=fake solo en tests (NODE_ENV=test)");
  const token = env.CLAUDE_CODE_OAUTH_TOKEN?.trim() || null;
  if (provider === "claude" && !token) throw new Error("falta CLAUDE_CODE_OAUTH_TOKEN");
  const model = env.LLM_MODEL?.trim() || DEFAULT_MODEL;
  if (!MODEL.test(model)) throw new Error("LLM_MODEL inválido");
  const pollMs = Number(env.WORKER_POLL_MS);
  const issued = env.CLAUDE_TOKEN_EMITIDO?.trim();
  const scheduler = env.WORKER_SCHEDULER?.trim() || "on";
  if (scheduler !== "on" && scheduler !== "off") throw new Error("WORKER_SCHEDULER inválido");
  if (scheduler === "off" && env.NODE_ENV !== "test") throw new Error("WORKER_SCHEDULER=off solo en tests (NODE_ENV=test)");
  return {
    provider,
    token,
    model,
    claudeBin: env.CLAUDE_BIN?.trim() || "claude",
    hcPingUrl: env.HC_PING_URL?.startsWith("https://") ? env.HC_PING_URL : null,
    tokenIssued: issued && isIsoDate(issued) ? issued : null,
    pollMs: Number.isInteger(pollMs) && pollMs >= 100 && pollMs <= 60_000 ? pollMs : 5000,
    databasePath: env.DATABASE_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "fit.db"),
    scheduler: scheduler === "on",
  };
}
