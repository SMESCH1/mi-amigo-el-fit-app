import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { TransientLlmError, type LlmImage, type LlmProvider, type LlmRequest } from "@/llm/provider";

/** Desde esta versión, --disallowedTools "*" deja tools: [] (visto en otro proyecto propio); en la 2.1.79 no las sacaba. */
export const MIN_CLAUDE_VERSION: readonly [number, number, number] = [2, 1, 274];
/** PATH de claude: el mismo para el control de versión y para el proveedor. En el contenedor, claude está en /usr/local/bin. */
export const DEFAULT_CLAUDE_PATH = "/usr/local/bin:/usr/bin:/bin";
const TIMEOUT_MS = 120_000; // spec 6.2
/** Después del resultado, unos segundos para salir solo; si no, se lo mata y el resultado vale igual (visto en otro proyecto propio). */
const GRACE_AFTER_RESULT_MS = 5_000;
/** Después de matarlo, cuánto se espera a que muera (el _esperar de otro proyecto propio). */
const WAIT_AFTER_KILL_MS = 30_000;
/** Después de que sale, un nieto que heredó los pipes no puede demorar el cierre: se los cierra a este plazo. */
const PIPES_AFTER_EXIT_MS = 1_000;
const MAX_LOOSE_LINES = 20;
// Solo sobre líneas sueltas (stderr) y resultados con error, nunca sobre el texto del modelo. Sin verificar
// contra un caso real: el worker trata el límite como transitorio igual (spec 6.2).
const LIMIT = /usage limit|limit reached|rate limit|límite de uso/i;
const SYSTEM = /unknown option|\/login|authentication_error|invalid api key|oauth token/i;
const SAFE_LABEL = /^[A-Za-z0-9_.:[\]-]{1,80}$/;

export type ClaudeFailureKind = "limit" | "system" | "unsafe" | "forbidden" | "timeout" | "transient";

/**
 * Error de claude -p con su tipo. El worker decide con el tipo (src/worker/run.ts):
 * - forbidden: claude intentó algo que depende de la entrada (herramientas, permission_denials, el token en la
 *   respuesta). El job falla sin reintentar.
 * - unsafe y system: la instalación no es la esperada (el evento de inicio, la autenticación, los flags). Se
 *   reintenta y avisa a Healthchecks, igual que timeout.
 * - limit y transient: se reintenta con backoff.
 */
export class ClaudeCliError extends TransientLlmError {
  constructor(
    readonly kind: ClaudeFailureKind,
    message: string,
  ) {
    super(message);
  }
}

export type InitInfo = { tools: number; mcpServers: number; model: string; permissionMode: string };

export type ClaudeCliOptions = {
  token: string;
  model: string;
  /** Por defecto, "claude" en el PATH. Los tests pasan node y el script falso en binArgs. */
  bin?: string;
  binArgs?: string[];
  /** PATH de claude. Por defecto, DEFAULT_CLAUDE_PATH: el mismo que tiene que usar installedClaudeVersion. */
  path?: string;
  timeoutMs?: number;
};

export type ClaudeArgsOptions = {
  /** Con imagen, el mensaje entra por stdin como un evento JSON (ADR-0009). Sin imagen, como texto plano, igual que siempre. */
  streamInput?: boolean;
};

/** Los flags de "clasificar" de otro proyecto propio: sin herramientas, sin MCP, sin sesión, modo manual. */
export function claudeArgs(model: string, system: string, { streamInput = false }: ClaudeArgsOptions = {}): string[] {
  return [
    "-p",
    "--output-format", "stream-json",
    // Verificado con 2.1.322 el 2026-11-12: con la imagen así, el inicio sigue con 0 herramientas y 0 MCP (ADR-0009).
    ...(streamInput ? ["--input-format", "stream-json"] : []),
    "--verbose",
    "--no-session-persistence",
    "--permission-prompts", "none",
    // Sin esto, con Sonnet 5 arranca en auto (visto en otro proyecto propio). El evento de inicio lo informa como "default".
    "--permission-mode", "manual",
    "--strict-mcp-config",
    "--model", model,
    "--disallowedTools", "*",
    "--max-turns", "3",
    "--system-prompt", system,
  ];
}

/**
 * El mensaje con imagen tal como lo lee `--input-format stream-json` (ADR-0009): una sola línea JSON terminada en
 * salto de línea, con la imagen primero y el texto después. Después se cierra stdin y claude responde una vez.
 */
export function streamJsonInput(text: string, image: LlmImage): string {
  const event = {
    type: "user",
    message: {
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } },
        { type: "text", text },
      ],
    },
    parent_tool_use_id: null,
  };
  return `${JSON.stringify(event)}\n`;
}

/**
 * Entorno desde cero: nada del proceso padre (ANTHROPIC_API_KEY, la URL de Healthchecks) llega a claude.
 * TMPDIR en el HOME de la llamada: el worker vive meses y /tmp es un tmpfs chico; lo que deje claude se borra con el HOME.
 */
export function claudeEnv(token: string, home: string, pathVariable: string): Record<string, string> {
  return {
    PATH: pathVariable,
    HOME: home,
    TMPDIR: home,
    LANG: "C.UTF-8",
    CLAUDE_CODE_OAUTH_TOKEN: token,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
  };
}

const label = (value: unknown) => (typeof value === "string" && SAFE_LABEL.test(value) ? value : "?");

/** El inicio tiene que venir sin herramientas ni MCP, con el modelo pedido y en default. */
function initProblem(event: Record<string, unknown>, model: string): string | null {
  const tools = event.tools;
  const servers = event.mcp_servers;
  if (!Array.isArray(tools) || !Array.isArray(servers)) return "el evento de inicio no informa tools y mcp_servers como listas";
  if (tools.length > 0) return `claude arrancó con ${tools.length} herramienta(s)`;
  if (servers.length > 0) return `claude arrancó con ${servers.length} servidor(es) MCP`;
  if (event.model !== model) return `claude arrancó con el modelo ${label(event.model)} en vez de ${label(model)}`;
  if (event.permissionMode !== "default") return `claude arrancó con permissionMode ${label(event.permissionMode)}`;
  return null;
}

/** tool_use, server_tool_use, mcp_tool_use, tool_result...: cualquier bloque de herramienta. */
function hasToolBlock(content: unknown): boolean {
  return (
    Array.isArray(content) &&
    content.some((block) => {
      const type = typeof block === "object" && block !== null ? String((block as { type?: unknown }).type) : "";
      return type.endsWith("tool_use") || type.endsWith("tool_result");
    })
  );
}

export type EventProblem = { kind: "unsafe" | "forbidden"; reason: string };

/**
 * Motivo para matar el proceso, o null. Un inicio que no coincide es de la instalación (unsafe); un bloque de
 * herramienta en un mensaje del asistente o del usuario depende de la entrada (forbidden).
 */
export function eventProblem(event: Record<string, unknown>, model: string): EventProblem | null {
  if (event.type === "system" && event.subtype === "init") {
    const reason = initProblem(event, model);
    return reason ? { kind: "unsafe", reason } : null;
  }
  if (event.type === "assistant" || event.type === "user") {
    const content = (event.message as { content?: unknown } | null | undefined)?.content;
    if (hasToolBlock(content)) return { kind: "forbidden", reason: `claude intentó usar una herramienta (evento ${event.type})` };
  }
  return null;
}

const JSON_BLOCK = /```(?:json)?\s*(\{[\s\S]*\})\s*```/;

/** El JSON de la respuesta, sacado de un bloque de código si viene envuelto. undefined si no es JSON. */
export function jsonFrom(text: string): unknown {
  const raw = JSON_BLOCK.exec(text)?.[1] ?? text.trim();
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** La versión al principio de `claude --version` ("2.1.285 (Claude Code)"), o null. */
export function parseClaudeVersion(text: string): [number, number, number] | null {
  const match = /^\s*(\d+)\.(\d+)\.(\d+)/.exec(text);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function versionIsSupported(version: readonly [number, number, number]): boolean {
  for (let i = 0; i < 3; i++) {
    if (version[i] !== MIN_CLAUDE_VERSION[i]) return version[i] > MIN_CLAUDE_VERSION[i];
  }
  return true;
}

/**
 * `claude --version` instalado, o null si no corre. Con el mismo PATH que el proveedor (si no, el control podría
 * mirar otro claude) y un HOME vacío: en el contenedor, el resto del disco es de solo lectura.
 */
export function installedClaudeVersion(bin = "claude", pathVariable = DEFAULT_CLAUDE_PATH): [number, number, number] | null {
  const home = mkdtempSync(path.join(os.tmpdir(), "claude-home-"));
  try {
    const run = spawnSync(bin, ["--version"], {
      encoding: "utf8",
      timeout: 60_000,
      cwd: home,
      // El cast: los tipos de Next piden NODE_ENV en ProcessEnv, y acá el entorno se arma a propósito sin él.
      env: { PATH: pathVariable, HOME: home, DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" } as unknown as NodeJS.ProcessEnv,
    });
    return run.status === 0 ? parseClaudeVersion(run.stdout) : null;
  } finally {
    removeDir(home);
  }
}

/**
 * Borra un directorio temporal sin tirar nunca error: no tiene que tapar el resultado ni el error de la llamada.
 * En Windows, un proceso recién muerto puede tener tomado el directorio unos instantes (EPERM): se reintenta y,
 * si igual no se puede, se avisa en el log con el código.
 */
function removeDir(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (err) {
    console.warn(`no se pudo borrar el temporal ${path.basename(dir)}: ${(err as NodeJS.ErrnoException).code ?? "error"}`);
  }
}

/** claude -p (ADR-0002), aislado como en otro proyecto propio. */
export class ClaudeCliProvider implements LlmProvider {
  readonly name = "claude";
  /** El evento de inicio de la última llamada: lo muestra el canario. */
  lastInit: InitInfo | null = null;

  constructor(private readonly options: ClaudeCliOptions) {}

  async complete(request: LlmRequest): Promise<unknown> {
    const system = `${request.system}\n\nRespondé solo con un objeto JSON que cumpla este JSON Schema, sin texto alrededor:\n${JSON.stringify(request.jsonSchema)}`;
    // HOME y directorio de trabajo nuevos y vacíos en cada llamada: sin ~/.claude ni CLAUDE.md.
    const home = mkdtempSync(path.join(os.tmpdir(), "claude-home-"));
    let cwd: string | undefined;
    try {
      cwd = mkdtempSync(path.join(os.tmpdir(), "claude-cwd-"));
      return await this.run(system, request, home, cwd);
    } finally {
      removeDir(home);
      if (cwd) removeDir(cwd);
    }
  }

  /** Corre claude y no termina (ni bien ni mal) hasta que el proceso murió: recién ahí se pueden borrar sus directorios. */
  private run(system: string, request: LlmRequest, home: string, cwd: string): Promise<unknown> {
    const { token, model } = this.options;
    const timeoutMs = this.options.timeoutMs ?? TIMEOUT_MS;
    const scrub = (text: string) => (token ? text.split(token).join("<token>") : text);
    const posix = process.platform !== "win32";

    // Una sola condición para los argumentos y para stdin: con imagen, los dos van por stream-json (ADR-0009).
    const image = request.image;

    return new Promise((resolve, reject) => {
      const child = spawn(this.options.bin ?? "claude", [...(this.options.binArgs ?? []), ...claudeArgs(model, system, { streamInput: Boolean(image) })], {
        cwd,
        env: claudeEnv(token, home, this.options.path ?? DEFAULT_CLAUDE_PATH) as unknown as NodeJS.ProcessEnv,
        stdio: ["pipe", "pipe", "pipe"],
        // Grupo propio: el timeout mata a claude y a sus subprocesos.
        detached: posix,
      });
      // Enseguida: si spawn falla (ENOENT, EMFILE), el error llega en el próximo tick y sin listener mataría al worker.
      // `fail` ya está definida cuando se emite.
      child.on("error", (err) => fail("system", `no se pudo ejecutar claude: ${err.message}`));
      let settled = false;
      let sawInit = false;
      let result: Record<string, unknown> | null = null;
      /** Lo matamos nosotros después del resultado: salir por señal no invalida la respuesta. */
      let killedAfterResult = false;
      let graceTimer: NodeJS.Timeout | undefined;
      let deadTimer: NodeJS.Timeout | undefined;
      const loose: string[] = [];

      const exited = () => child.pid === undefined || child.exitCode !== null || child.signalCode !== null;
      const kill = () => {
        try {
          if (posix && child.pid) process.kill(-child.pid, "SIGKILL");
          else child.kill("SIGKILL");
        } catch {
          // ya había terminado
        }
      };
      const stopTimers = () => {
        clearTimeout(timer);
        clearTimeout(graceTimer);
        clearTimeout(deadTimer);
      };
      /** Mata a claude y rechaza recién cuando murió (o a los 30 s), como el _esperar después de _matar de otro proyecto propio. */
      const fail = (kind: ClaudeFailureKind, message: string) => {
        if (settled) return;
        settled = true;
        stopTimers();
        kill();
        const error = new ClaudeCliError(kind, scrub(message));
        if (exited()) return reject(error);
        const cap = setTimeout(() => reject(error), WAIT_AFTER_KILL_MS);
        child.once("exit", () => {
          clearTimeout(cap);
          reject(error);
        });
      };
      /** El resultado ya llegó y claude no sale solo: se lo mata, y si ni así muere, es un error de sistema. */
      const killAfterResult = () => {
        if (settled || killedAfterResult) return;
        killedAfterResult = true;
        kill();
        deadTimer = setTimeout(() => {
          if (settled) return;
          settled = true;
          stopTimers();
          reject(new ClaudeCliError("system", "claude -p no terminó ni después de matarlo"));
        }, WAIT_AFTER_KILL_MS);
      };
      const timer = setTimeout(() => {
        if (result) killAfterResult();
        else fail("timeout", `claude -p tardó más de ${Math.round(timeoutMs / 1000)} s`);
      }, timeoutMs);

      const onLine = (line: string) => {
        if (settled) return;
        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
        } catch {
          const clean = scrub(line).replace(/\u001b\[[0-9;]*m/g, "").replace(/\p{Cc}/gu, " ").trim().slice(0, 300);
          if (clean && loose.length < MAX_LOOSE_LINES) loose.push(clean);
          return;
        }
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return;
        const event = parsed as Record<string, unknown>;
        const problem = eventProblem(event, model);
        if (problem) return fail(problem.kind, problem.reason);
        if (event.type === "system" && event.subtype === "init") {
          sawInit = true;
          this.lastInit = {
            tools: (event.tools as unknown[]).length,
            mcpServers: (event.mcp_servers as unknown[]).length,
            model: label(event.model),
            permissionMode: label(event.permissionMode),
          };
        }
        if (event.type === "result") {
          // Sin el inicio antes no se sabe con qué herramientas corrió.
          if (!sawInit) return fail("unsafe", "llegó el resultado antes del evento de inicio");
          const denials = event.permission_denials;
          if (denials != null && !(Array.isArray(denials) && denials.length === 0)) {
            return fail("forbidden", "claude intentó usar herramientas (permission_denials)");
          }
          result = event;
          graceTimer = setTimeout(killAfterResult, GRACE_AFTER_RESULT_MS);
        }
      };
      // readline reenvía los errores del pipe: sin listener serían una excepción no atrapada. El cierre lo maneja finish.
      createInterface({ input: child.stdout }).on("line", onLine).on("error", () => {});
      createInterface({ input: child.stderr }).on("line", onLine).on("error", () => {});

      /** Con el proceso ya muerto y los pipes cerrados: acepta el resultado o clasifica el error. */
      const finish = (code: number | null) => {
        if (settled) return;
        settled = true;
        stopTimers();
        const final = result;
        const text = typeof final?.result === "string" ? final.result : "";
        // Un resultado bueno vale si claude salió con 0, o si lo matamos nosotros después del resultado.
        const exitedOk = code === 0 || (code === null && killedAfterResult);
        if (final && final.is_error !== true && exitedOk) {
          const parsed = jsonFrom(text);
          // El token puede venir escapado (\uXXXX) dentro del JSON: se mira también lo que quedó después de parsearlo.
          if (token && (text.includes(token) || JSON.stringify(parsed ?? null).includes(token))) {
            return reject(new ClaudeCliError("forbidden", "la respuesta de claude contiene el token"));
          }
          return resolve(parsed);
        }
        const searched = [...loose, final?.is_error === true ? scrub(text) : ""].join(" ");
        const subtype = final ? `, ${label(final.subtype)}` : "";
        const cause = scrub(`código ${code ?? "por señal"}${subtype}${loose.length > 0 ? `: ${loose.slice(-3).join(" | ")}` : ""}`);
        if (LIMIT.test(searched)) return reject(new ClaudeCliError("limit", "Claude: límite de uso"));
        if (SYSTEM.test(searched) || !sawInit) return reject(new ClaudeCliError("system", `claude -p no pudo correr (${cause})`));
        return reject(new ClaudeCliError("transient", `claude -p falló (${cause})`));
      };

      child.once("exit", () => {
        // claude terminó: lo que quede de su grupo (un nieto) muere con él. El worker vive meses y no puede acumularlos.
        if (posix && child.pid) {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            // grupo vacío
          }
        }
        // Un nieto que heredó stdout o stderr los mantendría abiertos hasta el timeout: se cierran y llega el close.
        setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
        }, PIPES_AFTER_EXIT_MS).unref();
      });
      child.on("close", (code) => finish(code));

      child.stdin.on("error", () => {}); // murió antes de leer la entrada: el motivo sale por stdout
      child.stdin.end(image ? streamJsonInput(request.user, image) : request.user);
    });
  }
}
