import { getEventListeners } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { deleteWeight } from "@/body/service";
import { llmJobs, scheduledRuns } from "@/db/schema";
import { addEntry, listDay } from "@/diary/entries";
import { todayAR } from "@/lib/dates";
import { ClaudeCliError, type ClaudeFailureKind } from "@/llm/claude-cli";
import { FakeProvider } from "@/llm/fake-provider";
import { createGoalsChatTurn } from "@/llm/goals-chat";
import { claimNextJob, createParseJob, requeueStaleJobs, retryJob } from "@/llm/jobs";
import { labelImagePath } from "@/llm/label-images";
import { createLabelJob } from "@/llm/label-job";
import { TransientLlmError, type LlmProvider } from "@/llm/provider";
import { createSuggestJob } from "@/llm/suggest";
import { createWeeklySummaryJob } from "@/llm/weekly-summary";
import { saveGoals } from "@/profile/service";
import { requestTestPush } from "@/push/reminders";
import type { PushMessage, PushSender } from "@/push/send";
import { latestWeeklySummary } from "@/summary/weekly-stats";
import { testDb } from "@/test/db";
import { fakeJpeg, makeBodyProfile, makeFood, makePushSubscription } from "@/test/factories";
import { readHeartbeat } from "@/worker/heartbeat";
import { runOnce, runWorker } from "@/worker/run";

const DAY = "2026-11-12";
const INFO = { provider: "fake", model: null, claudeVersion: null, tokenIssued: null };
/** Para jobs insertados a mano: el default de next_attempt_at es el reloj de SQLite, que puede ir un ms adelante. */
const PAST = "2026-01-01T00:00:00.000Z";

function deps(provider: LlmProvider) {
  const db = testDb();
  const ping = vi.fn<(status: "ok" | "fail") => Promise<void>>(async () => {});
  const log = vi.fn<(message: string) => void>();
  // dirs se declara más abajo: anda porque deps se llama recién dentro de los tests.
  const labelsDir = mkdtempSync(path.join(os.tmpdir(), "fit-etiquetas-"));
  dirs.push(labelsDir);
  return { db, provider, ping, log, health: { failing: false }, labelsDir };
}

const throwing = (err: unknown): LlmProvider => ({
  name: "x",
  complete: async () => {
    throw err;
  },
});
const job = (d: ReturnType<typeof deps>) => d.db.select().from(llmJobs).get();
const pings = (d: ReturnType<typeof deps>, status: "ok" | "fail") => d.ping.mock.calls.filter(([s]) => s === status).length;

/**
 * Un db cuyo select dentro de una transacción falla mientras `shouldFail()` diga que sí: rompe claimNextJob fuera del
 * try de runOnce. Fuera de una transacción no falla: el barrido de las etiquetas (plan 7) también hace un select antes
 * de tomar el job, y ataja sus propios errores.
 */
function flakyDb(db: Db, shouldFail: () => boolean): Db {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === "select" && target.$client.inTransaction && shouldFail()) {
        return () => {
          throw new Error("SQLITE_BUSY: database is locked");
        };
      }
      const value = Reflect.get(target, prop, receiver) as unknown;
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  }) as Db;
}

const dirs: string[] = [];
function heartbeatPath() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fit-worker-"));
  dirs.push(dir);
  return path.join(dir, "worker-heartbeat.json");
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("runOnce", () => {
  it("sin jobs, idle", async () => {
    expect(await runOnce(deps(new FakeProvider()))).toBe("idle");
  });

  it("procesa un job y lo deja done con sus entradas; un job done saca al worker de failing", async () => {
    const d = deps(new FakeProvider());
    d.health.failing = true;
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    expect(await runOnce(d)).toBe("done");
    expect(listDay(d.db, DAY)).toHaveLength(1);
    expect(d.health.failing).toBe(false);
  });

  it("una respuesta que no valida dos veces deja el job failed, sin avisar a Healthchecks", async () => {
    const d = deps(new FakeProvider());
    createParseJob(d.db, { text: "fallar", date: DAY, meal: "cena" });
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)?.status).toBe("failed");
    expect(d.ping).not.toHaveBeenCalled();
  });

  it.each([
    ["ClaudeCliError transient", new ClaudeCliError("transient", "red caída")],
    ["ClaudeCliError limit", new ClaudeCliError("limit", "red caída")],
    ["TransientLlmError", new TransientLlmError("red caída")],
    ["SQLITE_BUSY", Object.assign(new Error("red caída"), { code: "SQLITE_BUSY" })],
    ["SQLITE_BUSY_SNAPSHOT", Object.assign(new Error("red caída"), { code: "SQLITE_BUSY_SNAPSHOT" })],
  ])("un error transitorio (%s) vuelve el job a pending con backoff, sin avisar", async (_name, err) => {
    const d = deps(throwing(err));
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    expect(await runOnce(d)).toBe("retry");
    expect(job(d)).toMatchObject({ status: "pending", lastError: "red caída" });
    expect(d.ping).not.toHaveBeenCalled();
    expect(d.health.failing).toBe(false);
  });

  it.each(["system", "unsafe", "timeout"] as const)(
    "un error %s reintenta y pasa a failing: avisa a Healthchecks una vez, al pasar",
    async (kind: ClaudeFailureKind) => {
      const d = deps(throwing(new ClaudeCliError(kind, "mal")));
      createParseJob(d.db, { text: "uno", date: DAY, meal: "cena" });
      createParseJob(d.db, { text: "dos", date: DAY, meal: "cena" });
      expect(await runOnce(d)).toBe("retry");
      expect(d.health.failing).toBe(true);
      expect(d.ping).toHaveBeenCalledTimes(1);
      expect(d.ping).toHaveBeenCalledWith("fail");
      expect(await runOnce(d)).toBe("retry");
      expect(d.ping).toHaveBeenCalledTimes(1); // ya estaba en failing
      expect(d.db.select().from(llmJobs).all().map((j) => j.status)).toEqual(["pending", "pending"]);
    },
  );

  it("forbidden (claude intentó usar herramientas) falla el job sin reintentar, avisa y pasa a failing", async () => {
    const d = deps(throwing(new ClaudeCliError("forbidden", "claude intentó usar herramientas (permission_denials)")));
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)).toMatchObject({ status: "failed", lastError: "claude intentó usar herramientas (permission_denials)" });
    expect(d.ping).toHaveBeenCalledWith("fail");
    expect(d.health.failing).toBe(true);
  });

  it("cualquier otro error (un bug) falla el job sin reintentar y avisa", async () => {
    const d = deps(throwing(new TypeError("cannot read properties of undefined")));
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)).toMatchObject({ status: "failed", lastError: "cannot read properties of undefined" });
    expect(d.ping).toHaveBeenCalledWith("fail");
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("error inesperado TypeError"));
  });

  it("si el job ya no es de este worker, no lo toca", async () => {
    const d = deps(new FakeProvider());
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    // Mientras el modelo responde, el job vuelve a la cola y lo toma otro.
    d.provider = {
      name: "x",
      complete: async () => {
        d.db.update(llmJobs).set({ status: "pending" }).run();
        claimNextJob(d.db);
        throw new Error("bug");
      },
    };
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)).toMatchObject({ status: "running", attempts: 2, lastError: null });
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("ya no era de este worker"));
  });

  it("un job de un tipo desconocido falla y avisa, en vez de quedar en running", async () => {
    const d = deps(new FakeProvider());
    d.db.insert(llmJobs).values({ kind: "otro" as never, inputText: "", date: DAY, meal: "cena", nextAttemptAt: PAST }).run();
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)).toMatchObject({ status: "failed", lastError: "tipo de job desconocido: otro" });
    expect(d.ping).toHaveBeenCalledWith("fail");
  });

  it("un job que no llamó a Claude no saca al worker de failing: sugerencia vencida, sin candidatos o resumen sin días", async () => {
    const d = deps(throwing(new Error("no se tenía que llamar a Claude")));
    d.health.failing = true;
    // De un día que ya pasó.
    d.db.insert(llmJobs).values({ kind: "suggest", inputText: "", date: "2026-01-01", meal: "cena", nextAttemptAt: PAST }).run();
    expect(await runOnce(d)).toBe("done");
    expect(d.db.select().from(llmJobs).all()).toEqual([]);
    expect(d.health.failing).toBe(true);

    saveGoals(d.db, { effectiveFrom: "2026-01-01", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" });
    createSuggestJob(d.db, { date: todayAR() }); // sin alimentos usados: sin candidatos
    expect(await runOnce(d)).toBe("done");
    createWeeklySummaryJob(d.db, "2026-11-02"); // sin días registrados
    expect(await runOnce(d)).toBe("done");
    expect(d.db.select().from(llmJobs).all().map((j) => j.status)).toEqual(["done", "done"]);
    expect(d.health.failing).toBe(true);
  });

  it("scrub saca el token de los logs y de la base", async () => {
    const d = { ...deps(throwing(new Error("falló con sk-secreto adentro"))), scrub: (s: string) => s.split("sk-secreto").join("<token>") };
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    await runOnce(d);
    expect(job(d)?.lastError).toBe("falló con <token> adentro");
    expect(d.log.mock.calls.flat().join(" ")).not.toContain("sk-secreto");
  });
});

describe("runOnce con una etiqueta (plan 7)", () => {
  const NO_CONTEXT = { codigo: null, fecha: null, comida: null };
  /** 20.000 bytes: para el proveedor falso es una foto legible; 500, una ilegible. */
  const label = (d: ReturnType<typeof deps>, size = 20_000) => createLabelJob(d.db, d.labelsDir, { image: fakeJpeg(size), context: NO_CONTEXT });

  it("la lee, deja el job done con los valores por 100 g, borra la foto y saca al worker de failing", async () => {
    const d = deps(new FakeProvider());
    d.health.failing = true;
    const created = label(d);
    expect(await runOnce(d)).toBe("done");
    expect(JSON.parse(job(d)?.resultJson ?? "null")).toMatchObject({ kcal: 452, proteinG: 6, carbsG: 60, fatG: 20, servingG: 25 });
    expect(existsSync(labelImagePath(d.labelsDir, created.id))).toBe(false);
    expect(d.log).toHaveBeenCalledWith(`job ${created.id} (label): etiqueta leída`);
    expect(d.health.failing).toBe(false);
  });

  it("una foto que no se puede leer falla sin avisar a Healthchecks", async () => {
    const d = deps(new FakeProvider());
    label(d, 500);
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)?.status).toBe("failed");
    expect(d.ping).not.toHaveBeenCalled();
  });

  it("sin la foto falla sin llamar a Claude ni avisar", async () => {
    const d = deps(throwing(new Error("no se tenía que llamar a Claude")));
    const created = label(d);
    rmSync(labelImagePath(d.labelsDir, created.id));
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)).toMatchObject({ status: "failed", lastError: `No está la foto del job ${created.id}` });
    expect(d.ping).not.toHaveBeenCalled();
  });

  it("si el worker se cortó leyéndola, al volver de la cola falla sin llamar a Claude ni avisar, y borra la foto", async () => {
    const d = deps(throwing(new Error("no se tenía que llamar a Claude")));
    const created = label(d);
    claimNextJob(d.db); // un worker anterior la tomó y lo mató un deploy
    requeueStaleJobs(d.db, new Date(), 0); // al arrancar
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)).toMatchObject({ status: "failed", attempts: 2, lastError: expect.stringContaining("el worker se cortó") });
    expect(existsSync(labelImagePath(d.labelsDir, created.id))).toBe(false);
    expect(d.ping).not.toHaveBeenCalled();
  });

  it.each([
    ["transient", new ClaudeCliError("transient", "red caída")],
    ["limit", new ClaudeCliError("limit", "límite de uso")],
    ["TransientLlmError", new TransientLlmError("red caída")],
    ["SQLITE_BUSY", Object.assign(new Error("base ocupada"), { code: "SQLITE_BUSY" })],
  ])("un error transitorio (%s) no se reintenta: falla, borra la foto y no avisa", async (_name, err) => {
    const d = deps(throwing(err));
    const created = label(d);
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)?.status).toBe("failed");
    expect(existsSync(labelImagePath(d.labelsDir, created.id))).toBe(false);
    expect(d.ping).not.toHaveBeenCalled();
  });

  it.each(["system", "unsafe", "timeout"] as const)("un error %s falla el job y pasa el worker a failing", async (kind: ClaudeFailureKind) => {
    const d = deps(throwing(new ClaudeCliError(kind, "mal")));
    label(d);
    expect(await runOnce(d)).toBe("failed");
    expect(job(d)?.status).toBe("failed");
    expect(d.health.failing).toBe(true);
    expect(d.ping).toHaveBeenCalledWith("fail");
  });

  it("forbidden y un error inesperado también avisan", async () => {
    for (const err of [new ClaudeCliError("forbidden", "herramientas"), new TypeError("bug")]) {
      const d = deps(throwing(err));
      label(d);
      expect(await runOnce(d)).toBe("failed");
      expect(d.ping).toHaveBeenCalledWith("fail");
    }
  });
});

describe("runWorker", () => {
  it("al arrancar devuelve a la cola el job que quedó en running, aunque sea reciente, y lo procesa; escribe el latido y para con la señal", async () => {
    const d = deps(new FakeProvider());
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    expect(claimNextJob(d.db)?.status).toBe("running"); // un worker anterior lo tomó y se cortó
    const controller = new AbortController();
    const file = heartbeatPath();
    const loop = runWorker({ ...d, heartbeatPath: file, pollMs: 20, info: INFO, signal: controller.signal, scheduler: false });
    await vi.waitFor(() => expect(listDay(d.db, DAY)).toHaveLength(1));
    expect(job(d)).toMatchObject({ status: "done", attempts: 2 });
    expect(d.log).toHaveBeenCalledWith("1 job(s) colgado(s) vuelven a la cola");
    expect(readHeartbeat(file)?.provider).toBe("fake");
    controller.abort();
    await loop;
  });

  it("sobrevive a un error inesperado del ciclo: lo loguea, avisa a Healthchecks y sigue con el próximo job", async () => {
    const d = deps(new FakeProvider());
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    let failures = 1;
    const flaky = flakyDb(d.db, () => failures-- > 0);
    const controller = new AbortController();
    const loop = runWorker({ ...d, db: flaky, heartbeatPath: heartbeatPath(), pollMs: 20, info: INFO, signal: controller.signal, scheduler: false });
    await vi.waitFor(() => expect(listDay(d.db, DAY)).toHaveLength(1));
    expect(d.ping).toHaveBeenCalledWith("fail");
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("error inesperado en el ciclo: Error: SQLITE_BUSY"));
    controller.abort();
    await loop;
  });

  it("errores seguidos: solo el primero avisa y se loguea completo; después de una vuelta sin error, se vuelve a contar", async () => {
    const d = deps(new FakeProvider());
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    let failures = 3;
    const flaky = flakyDb(d.db, () => failures-- > 0);
    const controller = new AbortController();
    const loop = runWorker({ ...d, db: flaky, heartbeatPath: heartbeatPath(), pollMs: 1, info: INFO, signal: controller.signal, scheduler: false });
    const full = () => d.log.mock.calls.filter(([m]) => m.startsWith("error inesperado en el ciclo:")).length;
    await vi.waitFor(() => expect(listDay(d.db, DAY)).toHaveLength(1));
    expect(full()).toBe(1);
    expect(d.log.mock.calls.filter(([m]) => m.includes("otra vez (")).map(([m]) => m)).toEqual([
      expect.stringContaining("(2 seguidos)"),
      expect.stringContaining("(3 seguidos)"),
    ]);
    expect(pings(d, "fail")).toBe(1);
    failures = 1;
    await vi.waitFor(() => expect(full()).toBe(2));
    expect(pings(d, "fail")).toBe(2);
    controller.abort();
    await loop;
  });

  it("el ping periódico refleja el estado: fail mientras health.failing", async () => {
    const d = deps(new FakeProvider());
    d.health.failing = true;
    const controller = new AbortController();
    const loop = runWorker({ ...d, heartbeatPath: heartbeatPath(), pollMs: 20, info: INFO, signal: controller.signal, scheduler: false });
    await vi.waitFor(() => expect(d.ping).toHaveBeenCalled());
    expect(d.ping.mock.calls[0]).toEqual(["fail"]);
    controller.abort();
    await loop;
  });

  it("barre las etiquetas aun sin el scheduler: una que nadie tomó en una hora falla y su foto se borra", async () => {
    const d = deps(new FakeProvider());
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000);
    const old = createLabelJob(d.db, d.labelsDir, { image: fakeJpeg(20_000), context: { codigo: null, fecha: null, comida: null }, now: twoHoursAgo });
    const file = labelImagePath(d.labelsDir, old.id);
    utimesSync(file, twoHoursAgo, twoHoursAgo);
    const controller = new AbortController();
    // scheduler: false, como en los E2E: el barrido no es una tarea programada.
    const loop = runWorker({ ...d, heartbeatPath: heartbeatPath(), pollMs: 20, info: INFO, signal: controller.signal, scheduler: false });
    await vi.waitFor(() => expect(existsSync(file)).toBe(false));
    expect(job(d)).toMatchObject({ status: "failed", lastError: "Nadie leyó la foto en una hora" });
    expect(d.log).toHaveBeenCalledWith("etiquetas: 1 vencida(s), 1 foto(s) borrada(s)");
    controller.abort();
    await loop;
  });

  it("un barrido que falla no tira el ciclo: lo loguea con el motivo, avisa a Healthchecks y la cola sigue", async () => {
    const d = deps(new FakeProvider());
    createLabelJob(d.db, d.labelsDir, { image: fakeJpeg(20_000), context: { codigo: null, fecha: null, comida: null }, now: new Date(Date.now() - 2 * 60 * 60_000) });
    d.db.run(sql`CREATE TRIGGER no_sweep BEFORE UPDATE ON llm_jobs WHEN NEW.last_error = 'Nadie leyó la foto en una hora' BEGIN SELECT RAISE(ABORT, 'disco lleno'); END`);
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    const controller = new AbortController();
    const loop = runWorker({ ...d, heartbeatPath: heartbeatPath(), pollMs: 20, info: INFO, signal: controller.signal, scheduler: false });
    await vi.waitFor(() => expect(listDay(d.db, DAY)).toHaveLength(1));
    expect(d.log).toHaveBeenCalledWith(expect.stringMatching(/^no se pudieron barrer las etiquetas: SqliteError SQLITE_CONSTRAINT\w*: disco lleno$/));
    expect(pings(d, "fail")).toBe(1);
    controller.abort();
    await loop;
  });

  it("con el barrido fallando, el ping periódico es fail; cuando un barrido sale bien, vuelve a ok", async () => {
    // Solo Date es falso, como en el test del scheduler: el barrido (cada minuto) y el ping (cada 5) miran Date.now().
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-11-12T10:00:00-03:00"));
      const d = deps(new FakeProvider());
      // etiquetas/ es un archivo: readdirSync da ENOTDIR en cada barrido, hasta que se arregla.
      const notADir = path.join(d.labelsDir, "etiquetas");
      writeFileSync(notADir, "no soy una carpeta");
      const sweepLogs = () => d.log.mock.calls.filter(([m]) => m.startsWith("no se pudieron barrer las etiquetas"));
      const controller = new AbortController();
      const loop = runWorker({ ...d, labelsDir: notADir, heartbeatPath: heartbeatPath(), pollMs: 5, info: INFO, signal: controller.signal, scheduler: false });
      // Primera vuelta: el ping periódico (todavía sin error) y el aviso del barrido.
      await vi.waitFor(() => expect(d.ping.mock.calls).toEqual([["ok"], ["fail"]]));
      expect(sweepLogs()).toEqual([[expect.stringMatching(/^no se pudieron barrer las etiquetas: Error ENOTDIR: ENOTDIR/)]]);
      // A los 5 minutos: el ping periódico es fail, y el mismo error no se vuelve a loguear ni a avisar.
      vi.setSystemTime(Date.now() + 5 * 60_000);
      await vi.waitFor(() => expect(d.ping.mock.calls).toEqual([["ok"], ["fail"], ["fail"]]));
      expect(sweepLogs()).toHaveLength(1);
      // Se arregla (una carpeta, con un resto viejo para ver el barrido): el próximo, al minuto, sale bien y el ping
      // siguiente vuelve a ok.
      rmSync(notADir);
      mkdirSync(notADir);
      const leftover = path.join(notADir, "7.jpg.tmp");
      writeFileSync(leftover, "resto");
      const old = new Date(Date.now() - 30 * 60_000);
      utimesSync(leftover, old, old);
      vi.setSystemTime(Date.now() + 60_000);
      await vi.waitFor(() => expect(d.log).toHaveBeenCalledWith("etiquetas: 0 vencida(s), 1 foto(s) borrada(s)"));
      vi.setSystemTime(Date.now() + 5 * 60_000);
      await vi.waitFor(() => expect(d.ping.mock.calls).toEqual([["ok"], ["fail"], ["fail"], ["ok"]]));
      expect(sweepLogs()).toHaveLength(1);
      controller.abort();
      await loop;
    } finally {
      vi.useRealTimers();
    }
  });

  it("dormir entre vueltas no deja listeners en la señal", async () => {
    const d = deps(new FakeProvider());
    const controller = new AbortController();
    const loop = runWorker({ ...d, heartbeatPath: heartbeatPath(), pollMs: 1, info: INFO, signal: controller.signal, scheduler: false });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(d.ping.mock.calls[0]).toEqual(["ok"]);
    expect(getEventListeners(controller.signal, "abort").length).toBeLessThanOrEqual(1);
    controller.abort();
    await loop;
  });
});

function recordingPush() {
  const sent: PushMessage[] = [];
  const push: PushSender = {
    send: async (_target, message) => {
      sent.push(message);
      return { ok: true };
    },
  };
  return { push, sent };
}

describe("runOnce con los jobs del plan 6", () => {
  it("suggest: arma las opciones con lo que comés y deja el job done", async () => {
    const d = deps(new FakeProvider());
    saveGoals(d.db, { effectiveFrom: "2026-01-01", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" });
    const banana = makeFood(d.db, { name: "Banana" });
    addEntry(d.db, { date: "2026-01-02", meal: "desayuno", foodId: banana.id, grams: 100 });
    createSuggestJob(d.db, { date: todayAR() });
    expect(await runOnce(d)).toBe("done");
    expect(job(d)).toMatchObject({ kind: "suggest", status: "done" });
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("(suggest): 2 opción(es)"));
  });

  it("weekly_summary: guarda el resumen con su texto y avisa que está listo", async () => {
    const { push, sent } = recordingPush();
    const d = { ...deps(new FakeProvider()), push };
    makePushSubscription(d.db);
    const food = makeFood(d.db);
    addEntry(d.db, { date: "2026-11-03", meal: "almuerzo", foodId: food.id, grams: 500 });
    createWeeklySummaryJob(d.db, "2026-11-02");
    expect(await runOnce(d)).toBe("done");
    expect(latestWeeklySummary(d.db)).toMatchObject({ weekStart: "2026-11-02", text: expect.stringContaining("1 de 7 días") });
    expect(sent.map((m) => m.title)).toEqual(["Tu resumen de la semana está listo"]);
  });

  it("weekly_summary sin días registrados: no llama a Claude ni avisa", async () => {
    const { push, sent } = recordingPush();
    const d = { ...deps(throwing(new Error("no se tenía que llamar a Claude"))), push };
    makePushSubscription(d.db);
    createWeeklySummaryJob(d.db, "2026-11-02");
    expect(await runOnce(d)).toBe("done");
    expect(latestWeeklySummary(d.db)?.text).toBeNull();
    expect(sent).toEqual([]);
  });

  it("un aviso del resumen que falla no hace fallar el job", async () => {
    const { push, sent } = recordingPush();
    const d = { ...deps(new FakeProvider()), push };
    makePushSubscription(d.db);
    addEntry(d.db, { date: "2026-11-03", meal: "almuerzo", foodId: makeFood(d.db).id, grams: 500 });
    createWeeklySummaryJob(d.db, "2026-11-02");
    // sendToAll ataja los errores del envío: lo que tiene que atajar run.ts es otra cosa, como claimRun sin su tabla.
    d.db.run(sql`DROP TABLE scheduled_runs`);
    expect(await runOnce(d)).toBe("done");
    expect(job(d)?.status).toBe("done");
    expect(latestWeeklySummary(d.db)).toMatchObject({ weekStart: "2026-11-02" });
    expect(sent).toEqual([]);
    expect(d.log).toHaveBeenCalledWith("aviso del resumen: SqliteError");
    expect(d.ping).not.toHaveBeenCalled();
  });
});

describe("runWorker y las tareas programadas", () => {
  it("corre el scheduler en cada vuelta: manda el aviso de prueba pedido desde Ajustes", async () => {
    const { push, sent } = recordingPush();
    const d = { ...deps(new FakeProvider()), push };
    makePushSubscription(d.db);
    requestTestPush(d.db);
    const controller = new AbortController();
    const loop = runWorker({ ...d, heartbeatPath: heartbeatPath(), pollMs: 20, info: INFO, signal: controller.signal });
    // toContain y no toEqual: con el reloj real, entre las 15 y las 17 también sale el aviso del almuerzo.
    await vi.waitFor(() => expect(sent.map((m) => m.title)).toContain("Aviso de prueba"));
    controller.abort();
    await loop;
  });

  it("un error del scheduler no frena la cola: con scheduled_runs borrada, el texto pendiente se procesa igual", async () => {
    const d = deps(new FakeProvider());
    d.db.run(sql`DROP TABLE scheduled_runs`);
    createParseJob(d.db, { text: "un mate", date: DAY, meal: "cena" });
    const controller = new AbortController();
    const loop = runWorker({ ...d, heartbeatPath: heartbeatPath(), pollMs: 20, info: INFO, signal: controller.signal });
    await vi.waitFor(() => expect(listDay(d.db, DAY)).toHaveLength(1));
    expect(job(d)?.status).toBe("done");
    expect(d.log).toHaveBeenCalledWith(expect.stringMatching(/^tareas programadas: Error: .*no such table: scheduled_runs/));
    expect(d.ping).toHaveBeenCalledWith("fail");
    controller.abort();
    await loop;
  });

  it("con el scheduler fallando, el ping periódico es fail; cuando se arregla, vuelve a ok", async () => {
    // Solo Date es falso: el ciclo duerme con timers reales y el ping periódico mira Date.now().
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-11-12T10:00:00-03:00"));
      const d = deps(new FakeProvider());
      d.db.run(sql`CREATE TRIGGER no_runs BEFORE INSERT ON scheduled_runs BEGIN SELECT RAISE(ABORT, 'disco lleno'); END`);
      const controller = new AbortController();
      const loop = runWorker({ ...d, heartbeatPath: heartbeatPath(), pollMs: 5, info: INFO, signal: controller.signal });
      // Primera vuelta: el ping periódico (todavía sin error) y el aviso del error, una sola vez aunque se repita.
      await vi.waitFor(() => expect(d.ping.mock.calls).toEqual([["ok"], ["fail"]]));
      vi.setSystemTime(Date.now() + 5 * 60_000);
      await vi.waitFor(() => expect(d.ping.mock.calls).toEqual([["ok"], ["fail"], ["fail"]]));
      // Se arregla: una vuelta sin errores (la limpieza del día queda anotada) resuelve el error.
      d.db.run(sql`DROP TRIGGER no_runs`);
      await vi.waitFor(() => expect(d.db.select().from(scheduledRuns).all().map((r) => r.key)).toContain("limpieza:2026-11-12"));
      vi.setSystemTime(Date.now() + 5 * 60_000);
      await vi.waitFor(() => expect(d.ping.mock.calls).toEqual([["ok"], ["fail"], ["fail"], ["ok"]]));
      controller.abort();
      await loop;
    } finally {
      vi.useRealTimers();
    }
  });

  it("con scheduler: false no corre (los E2E)", async () => {
    const { push, sent } = recordingPush();
    const d = { ...deps(new FakeProvider()), push };
    makePushSubscription(d.db);
    requestTestPush(d.db);
    const controller = new AbortController();
    const loop = runWorker({ ...d, heartbeatPath: heartbeatPath(), pollMs: 20, info: INFO, signal: controller.signal, scheduler: false });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(sent).toEqual([]);
    controller.abort();
    await loop;
  });
});

describe("runOnce con el asistente de metas (plan 8)", () => {
  it("responde el turno, saca al worker de failing y el log no lleva lo que escribió el usuario", async () => {
    const d = deps(new FakeProvider());
    d.health.failing = true;
    makeBodyProfile(d.db);
    createGoalsChatTurn(d.db, { text: "Quiero bajar sin pasar hambre" });
    expect(await runOnce(d)).toBe("done");
    expect(job(d)).toMatchObject({ kind: "goals_chat", status: "done" });
    expect(d.health.failing).toBe(false);
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("(goals_chat): respuesta"));
    expect(d.log.mock.calls.flat().join(" ")).not.toContain("hambre");
  });

  it("sin el peso no llama a Claude ni saca al worker de failing", async () => {
    const d = deps(throwing(new Error("no se tenía que llamar a Claude")));
    d.health.failing = true;
    makeBodyProfile(d.db);
    createGoalsChatTurn(d.db, { text: "hola" });
    deleteWeight(d.db, todayAR());
    expect(await runOnce(d)).toBe("done");
    expect(d.health.failing).toBe(true);
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining("(goals_chat): sin perfil o sin peso"));
  });

  it("una respuesta que no valida dos veces falla el turno sin avisar, y se puede reintentar", async () => {
    const d = deps({ name: "x", complete: async () => ({ mensaje: "" }) });
    makeBodyProfile(d.db);
    createGoalsChatTurn(d.db, { text: "hola" });
    expect(await runOnce(d)).toBe("failed");
    expect(d.ping).not.toHaveBeenCalled();
    expect(retryJob(d.db, job(d)!.id)).toBe(true);
  });
});
