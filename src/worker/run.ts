import { setTimeout as delay } from "node:timers/promises";
import type { Db } from "@/db/client";
import { ClaudeCliError } from "@/llm/claude-cli";
import { claimNextJob, failOwnedJob, requeueStaleJobs, scheduleRetry, type LlmJob } from "@/llm/jobs";
import { processGoalsChatJob } from "@/llm/goals-chat";
import { InterruptedLabelError, MissingLabelPhotoError, processLabelJob, sweepLabels } from "@/llm/label-job";
import { processParseJob } from "@/llm/process-job";
import { InvalidLlmResponseError, TransientLlmError, type LlmProvider } from "@/llm/provider";
import { processSuggestJob } from "@/llm/suggest";
import { processWeeklySummaryJob } from "@/llm/weekly-summary";
import type { PushSender } from "@/push/send";
import { writeHeartbeat, type Heartbeat } from "@/worker/heartbeat";
import { notifyWeeklySummary, runScheduler } from "@/worker/scheduler";

export type PingStatus = "ok" | "fail";
export type WorkerDeps = {
  db: Db;
  provider: LlmProvider;
  /** Healthchecks: nunca tira error ni loguea la URL. */
  ping: (status: PingStatus) => Promise<void>;
  log: (message: string) => void;
  /**
   * Estado para Healthchecks: true desde un error de la instalación (system, unsafe, forbidden o timeout) hasta el
   * próximo job done que llamó a Claude. Mientras sea true, el ping periódico manda fail.
   */
  health: { failing: boolean };
  /** Saca el token de lo que se loguea. Por defecto, nada. */
  scrub?: (text: string) => string;
  /** Avisos (ADR-0007). null o ausente: sin claves VAPID, apagados. */
  push?: PushSender | null;
  /** Carpeta de las fotos de las etiquetas (plan 7): /data/etiquetas en el servidor. */
  labelsDir: string;
};

/** Healthchecks cada 5 minutos (spec 6.2). */
const HEARTBEAT_EVERY_MS = 5 * 60_000;
/** Tope de la espera entre errores seguidos del ciclo. */
const MAX_ERROR_BACKOFF_MS = 5 * 60_000;
/** Las etiquetas vencidas y las fotos sueltas se barren al arrancar y una vez por minuto (plan 7, decisión 8). */
const SWEEP_EVERY_MS = 60_000;

const identity = (text: string) => text;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isSqliteBusy = (err: unknown) => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && code.startsWith("SQLITE_BUSY");
};

/** Pasa a failing y, si recién pasa, avisa a Healthchecks en el momento. */
async function markFailing(deps: WorkerDeps): Promise<void> {
  if (deps.health.failing) return;
  deps.health.failing = true;
  await deps.ping("fail");
}

type Outcome = "idle" | "done" | "retry" | "failed";

/**
 * Qué hacer con un job que tiró. Solo se reintenta lo transitorio: un bug no se reintenta 24 horas contra Claude.
 * - InvalidLlmResponseError: falla, sin avisar (spec 6.2). Incluye una etiqueta ilegible (UnreadableLabelError).
 * - MissingLabelPhotoError (plan 7): la foto de la etiqueta no está o no es un JPEG; falla sin avisar.
 * - InterruptedLabelError (plan 7): el worker se cortó leyendo la etiqueta y volvió de la cola; falla sin avisar y
 *   sin volver a llamar a Claude.
 * - forbidden (claude intentó usar herramientas o devolvió el token): falla y avisa.
 * - system, unsafe y timeout: reintenta y pasa a failing.
 * - limit, transient, cualquier TransientLlmError y SQLITE_BUSY: reintenta.
 * - cualquier otro error: falla y avisa.
 *
 * Una etiqueta nunca se reintenta (plan 7, decisión 7): el usuario está esperando en la pantalla y processLabelJob ya
 * borró la foto. Lo que se reintentaría falla en una sola pasada, y Healthchecks se entera igual que con el texto.
 */
async function handleFailure(deps: WorkerDeps, job: LlmJob, err: unknown): Promise<Outcome> {
  const scrub = deps.scrub ?? identity;
  const message = scrub(messageOf(err));
  const fail = (why: string) => {
    const changed = failOwnedJob(deps.db, job, message);
    deps.log(`job ${job.id}: falló${changed ? "" : " (ya no era de este worker)"} (${why}: ${message})`);
    return "failed" as const;
  };
  const retry = (why: string) => {
    if (job.kind === "label") return fail(`${why}, una etiqueta no se reintenta`);
    const outcome = scheduleRetry(deps.db, job, message);
    const giveUp = job.kind === "goals_chat" ? "una hora" : "24 horas";
    deps.log(`job ${job.id}: ${outcome === "failed" ? `falló después de ${giveUp}` : "reintento más tarde"} (${message})`);
    return outcome === "failed" ? ("failed" as const) : ("retry" as const);
  };

  if (err instanceof InvalidLlmResponseError) return fail("respuesta inválida");
  if (err instanceof MissingLabelPhotoError) return fail("sin la foto");
  if (err instanceof InterruptedLabelError) return fail("lectura cortada");
  if (err instanceof ClaudeCliError) {
    if (err.kind === "forbidden") {
      deps.health.failing = true;
      await deps.ping("fail");
      return fail("claude intentó algo prohibido");
    }
    // Fallar ruidosamente: algo de la instalación (token, flags, evento de inicio) o un claude que no termina.
    if (err.kind === "system" || err.kind === "unsafe" || err.kind === "timeout") await markFailing(deps);
    return retry(`claude ${err.kind}`);
  }
  if (err instanceof TransientLlmError || isSqliteBusy(err)) return retry("error transitorio");
  await deps.ping("fail");
  return fail(`error inesperado ${err instanceof Error ? err.name : "desconocido"}`);
}

/**
 * El barrido nunca tira el ciclo: devuelve "" si anduvo, o el error en una línea (nombre, código de fs o de SQLite y el
 * mensaje sin el token) para que runWorker lo loguee y avise como al scheduler. Se reintenta en el próximo minuto.
 */
function sweep(deps: WorkerDeps): string {
  try {
    const { expired, removed } = sweepLabels(deps.db, deps.labelsDir);
    if (expired + removed > 0) deps.log(`etiquetas: ${expired} vencida(s), ${removed} foto(s) borrada(s)`);
    return "";
  } catch (err) {
    const name = err instanceof Error ? err.name : "error";
    const code = (err as { code?: unknown } | null)?.code;
    const scrub = deps.scrub ?? identity;
    return `${name}${typeof code === "string" ? ` ${code}` : ""}: ${scrub(messageOf(err)).slice(0, 300)}`;
  }
}

/**
 * Procesa el job según su tipo (plan 6). Devuelve la línea del log y si llamó a Claude: solo una llamada que terminó
 * prueba que la instalación anda y saca al worker de failing.
 */
async function processJob(deps: WorkerDeps, job: LlmJob): Promise<{ line: string; calledClaude: boolean }> {
  switch (job.kind) {
    case "parse_text": {
      const result = await processParseJob(deps.db, job, deps.provider);
      return { line: `${result.entries} entrada(s), ${result.newFoods} alimento(s) nuevo(s)`, calledClaude: true };
    }
    case "suggest": {
      const result = await processSuggestJob(deps.db, job, deps.provider);
      const line = result.expired ? "sugerencia de un día que ya pasó, borrada" : `${result.options} opción(es)`;
      return { line, calledClaude: result.calledClaude };
    }
    case "weekly_summary": {
      const result = await processWeeklySummaryJob(deps.db, job, deps.provider);
      if (result.stats.daysLogged > 0) {
        try {
          await notifyWeeklySummary(deps.db, new Date(), { push: deps.push ?? null, log: deps.log }, result.stats.weekStart);
        } catch (err) {
          // El resumen ya quedó guardado: un aviso que no sale no lo deshace.
          deps.log(`aviso del resumen: ${err instanceof Error ? err.name : "error"}`);
        }
      }
      const missing = result.withText ? "" : `, sin texto${result.textProblem ? ` (${result.textProblem})` : ""}`;
      return { line: `resumen de la semana del ${result.stats.weekStart}${missing}`, calledClaude: result.calledClaude };
    }
    case "label": {
      // Una sola pasada (plan 7, decisión 7): si tira, handleFailure lo falla sin reintento. La foto ya se borró.
      await processLabelJob(deps.db, job, deps.provider, deps.labelsDir);
      return { line: "etiqueta leída", calledClaude: true };
    }
    case "goals_chat": {
      // El log no lleva lo que escribió el usuario ni la respuesta: solo si hubo propuesta (plan 8).
      const result = await processGoalsChatJob(deps.db, job, deps.provider);
      const line = result.calledClaude ? (result.proposal ? "respuesta con propuesta de metas" : "respuesta") : result.skipped;
      return { line, calledClaude: result.calledClaude };
    }
    default: {
      // La base no tiene un CHECK sobre kind: un tipo que este worker no conoce falla el job en vez de dejarlo en running.
      const kind: never = job.kind;
      throw new Error(`tipo de job desconocido: ${String(kind)}`);
    }
  }
}

/** Un job: done, failed o retry (con backoff hasta 24 horas). Ver handleFailure. */
export async function runOnce(deps: WorkerDeps): Promise<Outcome> {
  const job = claimNextJob(deps.db);
  if (!job) return "idle";
  try {
    const { line, calledClaude } = await processJob(deps, job);
    // Una sugerencia vencida o sin candidatos, o un resumen sin días, no prueban nada sobre el token.
    if (calledClaude) deps.health.failing = false;
    deps.log(`job ${job.id} (${job.kind}): ${line}`);
    return "done";
  } catch (err) {
    return handleFailure(deps, job, err);
  }
}

/** Espera sin dejar listeners colgados en la señal: el worker vive meses. */
const sleep = (ms: number, signal: AbortSignal) => delay(ms, undefined, { signal }).catch(() => {});

/**
 * El ciclo del worker: las tareas programadas y un job por vuelta, la cola cada pollMs, el latido en cada vuelta,
 * Healthchecks cada 5 minutos y el barrido de las etiquetas cada minuto.
 */
export async function runWorker(
  deps: WorkerDeps & {
    heartbeatPath: string;
    pollMs: number;
    info: Omit<Heartbeat, "at">;
    signal: AbortSignal;
    /** Tareas programadas (ADR-0008). false solo en los E2E (WORKER_SCHEDULER=off). */
    scheduler?: boolean;
  },
): Promise<void> {
  const scrub = deps.scrub ?? identity;
  // Con un solo worker (compose), al arrancar ninguno está en curso: todo lo que quedó en running vuelve a la cola.
  const requeued = requeueStaleJobs(deps.db, new Date(), 0);
  if (requeued > 0) deps.log(`${requeued} job(s) colgado(s) vuelven a la cola`);
  let lastPing = 0;
  let lastSweep = 0;
  let errors = 0;
  let schedulerError = "";
  let sweepError = "";
  while (!deps.signal.aborted) {
    try {
      writeHeartbeat(deps.heartbeatPath, { at: new Date().toISOString(), ...deps.info });
    } catch (err) {
      // En Windows (E2E), renombrar sobre un archivo que la app está leyendo puede fallar: el próximo latido lo arregla.
      deps.log(`no se pudo escribir el latido: ${err instanceof Error ? err.name : "error"}`);
    }
    if (Date.now() - lastPing >= HEARTBEAT_EVERY_MS) {
      lastPing = Date.now();
      // Un error del scheduler o del barrido sin resolver también es fail: si no, Healthchecks queda en verde con los
      // avisos muertos o con fotos que no se borran.
      await deps.ping(deps.health.failing || schedulerError !== "" || sweepError !== "" ? "fail" : "ok");
    }
    // Antes de tomar un job: al arrancar, una etiqueta vencida falla antes de que el worker la lea. No es una tarea de
    // scheduled_runs (corre cada minuto, no una vez por día) y no depende de WORKER_SCHEDULER=off.
    if (Date.now() - lastSweep >= SWEEP_EVERY_MS) {
      lastSweep = Date.now();
      const problem = sweep(deps);
      // Como el scheduler: el mismo error se loguea y avisa una sola vez, hasta que cambie o un barrido salga bien.
      if (problem !== "" && problem !== sweepError) {
        deps.log(`no se pudieron barrer las etiquetas: ${problem}`);
        await deps.ping("fail");
      }
      sweepError = problem;
    }
    if (deps.scheduler !== false) {
      try {
        await runScheduler(deps.db, new Date(), { push: deps.push ?? null, log: deps.log });
        // Una vuelta sin errores lo resuelve: el próximo ping periódico vuelve a ok.
        schedulerError = "";
      } catch (err) {
        // Corre cada pocos segundos: el mismo error se loguea y avisa una sola vez, hasta que cambie o se arregle. Mientras
        // tanto, el ping periódico manda fail.
        const message = `${err instanceof Error ? err.name : "error"}: ${scrub(messageOf(err)).slice(0, 300)}`;
        if (message !== schedulerError) {
          schedulerError = message;
          deps.log(`tareas programadas: ${message}`);
          await deps.ping("fail");
        }
      }
    }
    try {
      const outcome = await runOnce(deps);
      errors = 0;
      if (outcome === "idle") await sleep(deps.pollMs, deps.signal);
    } catch (err) {
      // Un error fuera del job (SQLITE_BUSY al tomarlo, un error de disco) no puede tirar el ciclo. Entre dos jobs no hay
      // ninguno en curso: si quedó uno en running, vuelve a la cola.
      try {
        requeueStaleJobs(deps.db, new Date(), 0);
      } catch {
        // la base sigue sin responder: se reintenta en la próxima vuelta
      }
      errors++;
      const name = err instanceof Error ? err.name : "error";
      if (errors === 1) {
        deps.log(`error inesperado en el ciclo: ${name}: ${scrub(messageOf(err)).slice(0, 300)}`);
        await deps.ping("fail");
      } else {
        deps.log(`error inesperado en el ciclo otra vez (${errors} seguidos): ${name}`);
      }
      await sleep(Math.min(deps.pollMs * 2 ** Math.min(errors, 10), MAX_ERROR_BACKOFF_MS), deps.signal);
    }
  }
}
