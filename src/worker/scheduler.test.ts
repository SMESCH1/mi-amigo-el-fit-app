import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { logWeight } from "@/body/service";
import type { Db } from "@/db/client";
import { llmJobs, scheduledRuns } from "@/db/schema";
import { addEntry } from "@/diary/entries";
import { timeAR } from "@/lib/dates";
import { createParseJob, failJob } from "@/llm/jobs";
import { WEEKLY_SUMMARY_MEAL } from "@/llm/weekly-summary";
import { saveGoals } from "@/profile/service";
import { requestTestPush, setReminderEnabled } from "@/push/reminders";
import type { PushMessage, PushResult, PushSender } from "@/push/send";
import { listPushSubscriptions } from "@/push/subscriptions";
import { testDb } from "@/test/db";
import { makeFood, makeGoalsChatTurn, makePushSubscription, makeSuggestion, PUSH_ENDPOINT } from "@/test/factories";
import { addWater } from "@/water/service";
import { dueDates, notifyWeeklySummary, runScheduler, weekToSummarize } from "@/worker/scheduler";

/** El instante de una hora argentina. Argentina está en UTC−3 todo el año. */
const ar = (date: string, time: string) => new Date(`${date}T${time}:00-03:00`);
const GOALS = { effectiveFrom: "2026-11-01", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" as const };

/** Una base con un iPhone suscripto y un PushSender que anota lo que manda. */
function setup(results: Record<string, PushResult> = {}) {
  const db = testDb();
  makePushSubscription(db);
  const sent: PushMessage[] = [];
  const push: PushSender = {
    send: async (target, message) => {
      sent.push(message);
      return results[target.endpoint] ?? { ok: true };
    },
  };
  return { db, sent, deps: { push, log: vi.fn<(message: string) => void>() } };
}

const runs = (db: Db) => db.select().from(scheduledRuns).all().map((r) => [r.key, r.result]);
const keys = (db: Db) => runs(db).map(([key]) => key);

describe("cuándo", () => {
  it("dueDates: la ventana de 2 horas desde la hora del aviso", () => {
    const almuerzo = 15 * 60;
    expect(dueDates(almuerzo, timeAR(ar("2026-11-13", "14:59")))).toEqual([]);
    expect(dueDates(almuerzo, timeAR(ar("2026-11-13", "15:00")))).toEqual(["2026-11-13"]);
    expect(dueDates(almuerzo, timeAR(ar("2026-11-13", "16:59")))).toEqual(["2026-11-13"]);
    expect(dueDates(almuerzo, timeAR(ar("2026-11-13", "17:00")))).toEqual([]);
  });

  it("dueDates: la cena de las 22:30 cruza la medianoche y sigue siendo del día anterior", () => {
    const cena = 22 * 60 + 30;
    expect(dueDates(cena, timeAR(ar("2026-11-13", "23:50")))).toEqual(["2026-11-13"]);
    expect(dueDates(cena, timeAR(ar("2026-11-14", "00:10")))).toEqual(["2026-11-13"]);
    expect(dueDates(cena, timeAR(ar("2026-11-14", "00:30")))).toEqual([]);
  });

  it("weekToSummarize: la semana anterior, desde el lunes a las 8 hasta el domingo", () => {
    expect(weekToSummarize(timeAR(ar("2026-11-16", "07:59")))).toBeNull();
    expect(weekToSummarize(timeAR(ar("2026-11-16", "08:00")))).toBe("2026-11-09");
    expect(weekToSummarize(timeAR(ar("2026-11-19", "15:00")))).toBe("2026-11-09");
    expect(weekToSummarize(timeAR(ar("2026-11-22", "23:59")))).toBe("2026-11-09");
    expect(weekToSummarize(timeAR(ar("2026-11-23", "08:00")))).toBe("2026-11-16");
  });
});

describe("el resumen semanal", () => {
  it("el lunes a las 8 crea el job de la semana anterior, una sola vez", async () => {
    const { db, deps } = setup();
    expect(await runScheduler(db, ar("2026-11-16", "07:59"), deps)).not.toContain("resumen:2026-11-09");
    expect(await runScheduler(db, ar("2026-11-16", "08:00"), deps)).toContain("resumen:2026-11-09");
    await runScheduler(db, ar("2026-11-16", "08:05"), deps);
    expect(db.select().from(llmJobs).all()).toMatchObject([
      { kind: "weekly_summary", date: "2026-11-09", meal: WEEKLY_SUMMARY_MEAL, status: "pending" },
    ]);
    expect(runs(db)).toContainEqual(["resumen:2026-11-09", expect.stringMatching(/^job \d+$/)]);
  });

  it("si el worker estuvo caído el lunes, lo crea cuando vuelve, aunque sea jueves", async () => {
    const { db, deps } = setup();
    expect(await runScheduler(db, ar("2026-11-19", "15:00"), deps)).toContain("resumen:2026-11-09");
  });

  it("no depende de los avisos: sin claves VAPID también se crea", async () => {
    expect(await runScheduler(testDb(), ar("2026-11-16", "09:00"), { push: null, log: vi.fn() })).toContain("resumen:2026-11-09");
  });
});

describe("los avisos con hora", () => {
  it("almuerzo sin registrar a las 15: manda una vez, con el link a la hoja de carga de ese día", async () => {
    const { db, sent, deps } = setup();
    expect(await runScheduler(db, ar("2026-11-13", "15:00"), deps)).toContain("aviso:almuerzo:2026-11-13");
    await runScheduler(db, ar("2026-11-13", "15:05"), deps);
    expect(sent).toEqual([
      { title: "¿Qué almorzaste?", body: "Todavía no registraste el almuerzo.", url: "/agregar?fecha=2026-11-13&comida=almuerzo", tag: "aviso-almuerzo" },
    ]);
    expect(runs(db)).toContainEqual(["aviso:almuerzo:2026-11-13", "enviado a 1"]);
  });

  it("un texto del almuerzo que falló no cuenta como cargado: avisa igual", async () => {
    const { db, sent, deps } = setup();
    const job = createParseJob(db, { text: "milanesa con puré", date: "2026-11-13", meal: "almuerzo" });
    failJob(db, job.id, "no validó");
    await runScheduler(db, ar("2026-11-13", "15:00"), deps);
    expect(sent.map((m) => m.tag)).toEqual(["aviso-almuerzo"]);
  });

  it("con el almuerzo cargado, o con un texto del almuerzo en curso, no avisa", async () => {
    const loaded = setup();
    addEntry(loaded.db, { date: "2026-11-13", meal: "almuerzo", foodId: makeFood(loaded.db).id, grams: 100 });
    await runScheduler(loaded.db, ar("2026-11-13", "15:00"), loaded.deps);
    expect(runs(loaded.db)).toContainEqual(["aviso:almuerzo:2026-11-13", "no hacía falta"]);
    const writing = setup();
    createParseJob(writing.db, { text: "milanesa con puré", date: "2026-11-13", meal: "almuerzo" });
    await runScheduler(writing.db, ar("2026-11-13", "15:00"), writing.deps);
    expect([...loaded.sent, ...writing.sent]).toEqual([]);
  });

  it("pasada la ventana de 2 horas no avisa ni lo anota", async () => {
    const { db, sent, deps } = setup();
    await runScheduler(db, ar("2026-11-13", "17:00"), deps);
    expect(sent).toEqual([]);
    expect(keys(db)).not.toContain("aviso:almuerzo:2026-11-13");
  });

  it("la cena a las 00:10 todavía es la del día anterior", async () => {
    const { db, sent, deps } = setup();
    await runScheduler(db, ar("2026-11-14", "00:10"), deps);
    expect(sent.map((m) => m.url)).toEqual(["/agregar?fecha=2026-11-13&comida=cena"]);
  });

  it("agua a las 18: avisa si va por debajo de la mitad de la meta; sin meta, nunca", async () => {
    const low = setup();
    saveGoals(low.db, GOALS);
    addWater(low.db, "2026-11-13", 1000);
    await runScheduler(low.db, ar("2026-11-13", "18:00"), low.deps);
    expect(low.sent).toEqual([{ title: "Agua", body: "Llevás 1.000 de 2.500 ml.", url: "/", tag: "aviso-agua" }]);

    const enough = setup();
    saveGoals(enough.db, GOALS);
    addWater(enough.db, "2026-11-13", 1300);
    await runScheduler(enough.db, ar("2026-11-13", "18:00"), enough.deps);
    const noGoals = setup();
    await runScheduler(noGoals.db, ar("2026-11-13", "18:00"), noGoals.deps);
    expect([...enough.sent, ...noGoals.sent]).toEqual([]);
  });

  it("pesarse viene apagado; prendido, avisa si el último peso tiene más de 3 días", async () => {
    const { db, sent, deps } = setup();
    logWeight(db, "2026-11-09", 82);
    await runScheduler(db, ar("2026-11-13", "09:00"), deps);
    expect(sent).toEqual([]);
    setReminderEnabled(db, "peso", true);
    await runScheduler(db, ar("2026-11-13", "09:01"), deps);
    expect(sent).toEqual([{ title: "Pesarse", body: "Tu último peso es del 9/11.", url: "/progreso", tag: "aviso-peso" }]);

    const recent = setup();
    setReminderEnabled(recent.db, "peso", true);
    logWeight(recent.db, "2026-11-10", 82);
    await runScheduler(recent.db, ar("2026-11-13", "09:00"), recent.deps);
    expect(recent.sent).toEqual([]);
  });

  it("un aviso apagado no se manda ni se anota; sin suscripciones o sin claves VAPID, tampoco", async () => {
    const off = setup();
    setReminderEnabled(off.db, "almuerzo", false);
    await runScheduler(off.db, ar("2026-11-13", "15:00"), off.deps);
    const nobody = testDb();
    await runScheduler(nobody, ar("2026-11-13", "15:00"), off.deps);
    const noKeys = setup();
    await runScheduler(noKeys.db, ar("2026-11-13", "15:00"), { push: null, log: vi.fn() });
    expect(off.sent).toEqual([]);
    for (const db of [off.db, nobody, noKeys.db]) expect(keys(db)).not.toContain("aviso:almuerzo:2026-11-13");
  });

  it("una suscripción vencida (410) se borra", async () => {
    const { db, deps } = setup({ [PUSH_ENDPOINT]: { ok: false, gone: true, status: 410, error: "WebPushError" } });
    await runScheduler(db, ar("2026-11-13", "15:00"), deps);
    expect(listPushSubscriptions(db)).toEqual([]);
    expect(runs(db)).toContainEqual(["aviso:almuerzo:2026-11-13", "enviado a 0"]);
  });
});

describe("aviso de prueba y limpieza", () => {
  it("manda el aviso de prueba pedido desde Ajustes, una vez", async () => {
    const { db, sent, deps } = setup();
    requestTestPush(db, ar("2026-11-13", "10:00"));
    await runScheduler(db, ar("2026-11-13", "10:00"), deps);
    await runScheduler(db, ar("2026-11-13", "10:01"), deps);
    expect(sent.map((m) => m.title)).toEqual(["Aviso de prueba"]);
  });

  it("borra una vez por día las sugerencias de días anteriores", async () => {
    const { db, deps } = setup();
    const food = makeFood(db);
    makeSuggestion(db, { date: "2026-11-12", foodId: food.id });
    expect(await runScheduler(db, ar("2026-11-13", "10:00"), deps)).toContain("limpieza:2026-11-13");
    makeSuggestion(db, { date: "2026-11-12", foodId: food.id });
    expect(await runScheduler(db, ar("2026-11-13", "11:00"), deps)).not.toContain("limpieza:2026-11-13");
    expect(db.select().from(llmJobs).all().filter((j) => j.kind === "suggest")).toHaveLength(1);
  });

  it("la limpieza borra la charla de metas que empezó hace más de 30 días (H7)", async () => {
    const { db, deps } = setup();
    makeGoalsChatTurn(db, { date: "2026-10-13" });
    makeGoalsChatTurn(db, { date: "2026-11-01" });
    await runScheduler(db, ar("2026-11-12", "10:00"), deps);
    expect(db.select().from(llmJobs).all().filter((j) => j.kind === "goals_chat")).toHaveLength(2);
    await runScheduler(db, ar("2026-11-13", "10:00"), deps);
    expect(db.select().from(llmJobs).all().filter((j) => j.kind === "goals_chat")).toEqual([]);
    expect(runs(db)).toContainEqual(["limpieza:2026-11-13", "0 sugerencia(s) vieja(s), 2 mensaje(s) de una charla de metas vencida"]);
  });
});

describe("una tarea rota", () => {
  it("no impide las demás: el aviso del almuerzo sale y al final tira un error con lo que falló", async () => {
    const { db, sent, deps } = setup();
    // Crear el job del resumen falla (disco lleno, por ejemplo); leer llm_jobs, para el aviso del almuerzo, anda.
    db.run(sql`CREATE TRIGGER no_jobs BEFORE INSERT ON llm_jobs BEGIN SELECT RAISE(ABORT, 'disco lleno'); END`);
    // Lunes 16 a las 15: tocan el resumen de la semana anterior, la limpieza y el aviso del almuerzo.
    await expect(runScheduler(db, ar("2026-11-16", "15:00"), deps)).rejects.toThrow(/^resumen: .*disco lleno$/);
    expect(sent.map((m) => m.tag)).toEqual(["aviso-almuerzo"]);
    expect(keys(db)).toEqual(expect.arrayContaining(["limpieza:2026-11-16", "aviso:almuerzo:2026-11-16"]));
    expect(keys(db)).not.toContain("resumen:2026-11-09"); // la transacción no deja la semana reclamada sin job
  });

  it("junta los errores de todas las tareas en uno", async () => {
    const { db, deps } = setup();
    db.run(sql`DROP TABLE scheduled_runs`);
    await expect(runScheduler(db, ar("2026-11-16", "15:00"), deps)).rejects.toThrow(
      /^resumen: .*scheduled_runs.*; limpieza: .*; aviso almuerzo del 2026-11-16: .*scheduled_runs/,
    );
  });
});

describe("notifyWeeklySummary", () => {
  it("avisa que el resumen está listo una sola vez por semana, si el aviso está prendido", async () => {
    const { db, sent, deps } = setup();
    const at = ar("2026-11-16", "08:01");
    expect(await notifyWeeklySummary(db, at, deps, "2026-11-09")).toBe(true);
    expect(await notifyWeeklySummary(db, at, deps, "2026-11-09")).toBe(false);
    expect(sent).toEqual([{ title: "Tu resumen de la semana está listo", body: "Miralo en Progreso.", url: "/progreso", tag: "aviso-resumen" }]);
    const off = setup();
    setReminderEnabled(off.db, "resumen", false);
    expect(await notifyWeeklySummary(off.db, at, off.deps, "2026-11-09")).toBe(false);
    expect(await notifyWeeklySummary(off.db, at, { push: null, log: vi.fn() }, "2026-11-09")).toBe(false);
    expect(off.sent).toEqual([]);
  });
});
