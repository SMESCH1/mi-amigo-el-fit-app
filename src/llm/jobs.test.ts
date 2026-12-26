import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import { llmJobs, type JobStatus } from "@/db/schema";
import {
  claimNextJob, completeJob, createParseJob, deleteOwnedJob, discardJob, failJob, failOwnedJob, isOrphanedRunning, listOpenJobs, MAX_OPEN_TEXTS, nextAttemptAt,
  requeueStaleJobs, retryJob, scheduleRetry, workerSummary,
} from "@/llm/jobs";
import { testDb } from "@/test/db";

const T0 = new Date("2026-11-12T15:00:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

/** Un mensaje del asistente de metas (plan 8), pendiente desde `createdAt`. */
const goalsChatJob = (db: Db, createdAt: Date) =>
  db
    .insert(llmJobs)
    .values({ kind: "goals_chat", inputText: "hola", date: "2026-11-12", meal: "colacion", createdAt: createdAt.toISOString(), nextAttemptAt: createdAt.toISOString() })
    .returning()
    .get();

describe("crear y tomar", () => {
  it("crea un job pendiente con el texto recortado", () => {
    const db = testDb();
    const job = createParseJob(db, { text: "  2 empanadas de carne  ", date: "2026-11-12", meal: "cena", now: T0 });
    expect(job).toMatchObject({ kind: "parse_text", inputText: "2 empanadas de carne", date: "2026-11-12", meal: "cena", status: "pending", attempts: 0 });
    expect(job.nextAttemptAt).toBe(T0.toISOString());
  });

  it("rechaza texto vacío, demasiado largo, o fecha y comida inválidas", () => {
    const db = testDb();
    expect(() => createParseJob(db, { text: "  ", date: "2026-11-12", meal: "cena" })).toThrow("Escribí qué comiste");
    expect(() => createParseJob(db, { text: "a".repeat(301), date: "2026-11-12", meal: "cena" })).toThrow("Hasta 300 letras");
    expect(() => createParseJob(db, { text: "pan", date: "2026-13-01", meal: "cena" })).toThrow("Fecha inválida");
    expect(() => createParseJob(db, { text: "pan", date: "2026-11-12", meal: "brunch" as never })).toThrow("Comida inválida");
  });

  it("con 20 textos esperando (pending o running) no crea otro; los fallados, los hechos y las etiquetas no cuentan", () => {
    const db = testDb();
    const texts = Array.from({ length: MAX_OPEN_TEXTS }, (_, i) => createParseJob(db, { text: `texto ${i}`, date: "2026-11-12", meal: "cena", now: T0 }));
    expect(MAX_OPEN_TEXTS).toBe(20);
    claimNextJob(db, T0); // uno en running también espera
    const tooMany = () => createParseJob(db, { text: "uno más", date: "2026-11-12", meal: "cena", now: T0 });
    expect(tooMany).toThrow(new Error("Hay muchos textos esperando. Probá en un rato."));
    expect(db.select().from(llmJobs).all()).toHaveLength(MAX_OPEN_TEXTS);

    db.insert(llmJobs).values({ kind: "label", inputText: "{}", date: "2026-11-12", meal: "colacion", nextAttemptAt: T0.toISOString() }).run();
    expect(tooMany).toThrow("Hay muchos textos esperando");
    failJob(db, texts[1].id, "no validó");
    expect(tooMany()).toMatchObject({ status: "pending", inputText: "uno más" });
    expect(tooMany).toThrow("Hay muchos textos esperando");
  });

  it("toma el más viejo que ya puede intentarse y lo pasa a running", () => {
    const db = testDb();
    const first = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    createParseJob(db, { text: "dos", date: "2026-11-12", meal: "cena", now: at(1) });
    const claimed = claimNextJob(db, at(2));
    expect(claimed).toMatchObject({ id: first.id, status: "running", attempts: 1 });
    expect(claimNextJob(db, at(2))?.inputText).toBe("dos");
    expect(claimNextJob(db, at(2))).toBeUndefined();
  });

  it("no toma un job cuyo próximo intento es futuro", () => {
    const db = testDb();
    const job = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    scheduleRetry(db, claimNextJob(db, T0)!, "red caída", T0);
    expect(claimNextJob(db, at(0.5))).toBeUndefined();
    expect(claimNextJob(db, at(1))?.id).toBe(job.id);
  });
});

describe("lease: el job es de quien lo tomó", () => {
  it("deleteOwnedJob borra el job solo si sigue siendo de quien lo tomó", () => {
    const db = testDb();
    createParseJob(db, { text: "a", date: "2026-11-12", meal: "cena", now: T0 });
    const lease = claimNextJob(db, T0);
    if (!lease) throw new Error("no se tomó el job");
    expect(deleteOwnedJob(db, { ...lease, attempts: lease.attempts + 1 })).toBe(false);
    expect(deleteOwnedJob(db, lease)).toBe(true);
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });

  it("completeJob con el lease de una toma anterior tira y no toca el job", () => {
    const db = testDb();
    createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    const old = claimNextJob(db, T0)!;
    expect(requeueStaleJobs(db, at(1), 0)).toBe(1);
    const again = claimNextJob(db, at(1))!;
    expect(again.attempts).toBe(old.attempts + 1);
    expect(() => completeJob(db, old, {}, at(2))).toThrow(`El job ${old.id} ya no es de este worker`);
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "running", attempts: 2, resultJson: null });
    completeJob(db, again, {}, at(2));
    expect(db.select().from(llmJobs).get()?.status).toBe("done");
  });

  it("completeJob sobre un job que nadie tomó tira", () => {
    const db = testDb();
    const job = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    expect(() => completeJob(db, job, {}, T0)).toThrow("ya no es de este worker");
  });

  it("un scheduleRetry o un failOwnedJob tardíos no tocan un job done", () => {
    const db = testDb();
    createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    const job = claimNextJob(db, T0)!;
    completeJob(db, job, { entries: 1 }, at(1));
    scheduleRetry(db, job, "tarde", at(2));
    expect(failOwnedJob(db, job, "tarde", at(2))).toBe(false);
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "done", lastError: null });
  });

  it("failOwnedJob falla el job que sigue siendo de quien lo tomó", () => {
    const db = testDb();
    createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    const job = claimNextJob(db, T0)!;
    expect(failOwnedJob(db, job, "un bug", at(1))).toBe(true);
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "failed", lastError: "un bug" });
  });
});

describe("reintentos", () => {
  it("backoff de 1, 5 y 15 minutos, y después cada hora", () => {
    expect(nextAttemptAt(1, T0)).toBe(at(1).toISOString());
    expect(nextAttemptAt(2, T0)).toBe(at(5).toISOString());
    expect(nextAttemptAt(3, T0)).toBe(at(15).toISOString());
    expect(nextAttemptAt(4, T0)).toBe(at(60).toISOString());
    expect(nextAttemptAt(9, T0)).toBe(at(60).toISOString());
  });

  it("vuelve a pending con el error, o falla si se pasaría de 24 horas desde la creación", () => {
    const db = testDb();
    createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    const first = claimNextJob(db, at(10))!;
    expect(first.attempts).toBe(1);
    expect(scheduleRetry(db, first, "timeout", at(10))).toBe("pending");
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "pending", lastError: "timeout", nextAttemptAt: at(11).toISOString() });
    db.update(llmJobs).set({ attempts: 5 }).run();
    const late = claimNextJob(db, at(24 * 60 - 30))!;
    expect(late.attempts).toBe(6);
    expect(scheduleRetry(db, late, "timeout", at(24 * 60 - 30))).toBe("failed");
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "failed", lastError: "timeout" });
  });

  it("un mensaje del asistente de metas se reintenta solo durante su primera hora; un texto, no (H11)", () => {
    const db = testDb();
    const chat = goalsChatJob(db, T0);
    const text = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    // Intentos a los 0, 1, 6 y 21 minutos. El quinto sería a los 81, pasada la hora: falla.
    const outcomes = [0, 1, 6, 21].map((minute) => {
      const job = claimNextJob(db, at(minute))!;
      expect(job.id).toBe(chat.id);
      return scheduleRetry(db, job, "Claude: límite de uso", at(minute));
    });
    expect(outcomes).toEqual(["pending", "pending", "pending", "failed"]);
    expect(db.select().from(llmJobs).where(eq(llmJobs.id, chat.id)).get()).toMatchObject({ status: "failed", attempts: 4, lastError: "Claude: límite de uso" });
    // Un texto con los mismos intentos sigue en la cola: tiene 24 horas.
    db.update(llmJobs).set({ attempts: 3 }).where(eq(llmJobs.id, text.id)).run();
    expect(scheduleRetry(db, claimNextJob(db, at(21))!, "Claude: límite de uso", at(21))).toBe("pending");
    // "Probar de nuevo" (un toque del usuario) le da otra hora.
    expect(retryJob(db, chat.id, at(120))).toBe(true);
    db.update(llmJobs).set({ nextAttemptAt: at(200).toISOString() }).where(eq(llmJobs.id, text.id)).run();
    expect(scheduleRetry(db, claimNextJob(db, at(120))!, "Claude: límite de uso", at(120))).toBe("pending");
  });

  it("un mensaje del asistente de metas colgado en running falla si pasó su primera hora", () => {
    const db = testDb();
    const old = goalsChatJob(db, T0);
    const recent = goalsChatJob(db, at(30));
    claimNextJob(db, at(61));
    claimNextJob(db, at(61));
    expect(requeueStaleJobs(db, at(61), 0)).toBe(1);
    const rows = db.select().from(llmJobs).orderBy(llmJobs.id).all();
    expect(rows.map((r) => [r.id, r.status, r.lastError])).toEqual([
      [old.id, "failed", "El worker se cortó y pasó una hora"],
      [recent.id, "pending", null],
    ]);
  });

  it("devuelve a pending los jobs colgados en running hace más de 10 minutos", () => {
    const db = testDb();
    createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    claimNextJob(db, T0);
    expect(requeueStaleJobs(db, at(5))).toBe(0);
    expect(requeueStaleJobs(db, at(11))).toBe(1);
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "pending", nextAttemptAt: at(11).toISOString() });
  });

  it("claimNextJob devuelve a la cola el job colgado a los 11 minutos, no a los 5, y lo vuelve a tomar", () => {
    const db = testDb();
    const job = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    expect(claimNextJob(db, T0)).toMatchObject({ id: job.id, attempts: 1 });
    expect(claimNextJob(db, at(5))).toBeUndefined();
    expect(db.select().from(llmJobs).get()?.status).toBe("running");
    expect(claimNextJob(db, at(11))).toMatchObject({ id: job.id, status: "running", attempts: 2 });
  });

  it("con 0 minutos vuelven todos los running, aunque sean recientes; los creados hace más de 24 horas fallan", () => {
    const db = testDb();
    const old = createParseJob(db, { text: "viejo", date: "2026-11-12", meal: "cena", now: T0 });
    const recent = createParseJob(db, { text: "nuevo", date: "2026-11-12", meal: "cena", now: at(24 * 60) });
    expect(claimNextJob(db, at(24 * 60))?.id).toBe(old.id);
    expect(claimNextJob(db, at(24 * 60))?.id).toBe(recent.id);
    expect(requeueStaleJobs(db, at(24 * 60 + 1))).toBe(0); // con los 10 minutos por defecto, ninguno está colgado
    expect(requeueStaleJobs(db, at(24 * 60 + 1), 0)).toBe(1);
    const rows = db.select().from(llmJobs).orderBy(llmJobs.id).all();
    expect(rows.map((r) => [r.id, r.status])).toEqual([
      [old.id, "failed"],
      [recent.id, "pending"],
    ]);
    expect(rows[0].lastError).toBe("El worker se cortó y pasaron 24 horas");
    expect(rows[1].nextAttemptAt).toBe(at(24 * 60 + 1).toISOString());
  });

  it("reintentar un job fallado lo vuelve a la cola como nuevo; descartar lo borra", () => {
    const db = testDb();
    const job = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    failJob(db, job.id, "no validó", T0);
    expect(retryJob(db, job.id, at(60))).toBe(true);
    expect(db.select().from(llmJobs).get()).toMatchObject({
      status: "pending", attempts: 0, lastError: null, createdAt: at(60).toISOString(), nextAttemptAt: at(60).toISOString(),
    });
    expect(retryJob(db, job.id, at(61))).toBe(false); // ya no está fallado
    failJob(db, job.id, "otra vez", at(62));
    expect(discardJob(db, job.id)).toBe(true);
    expect(discardJob(db, job.id)).toBe(false);
  });

  it("descartar borra jobs fallados o pendientes, nunca uno que corre", () => {
    const db = testDb();
    const running = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    expect(claimNextJob(db, T0)?.id).toBe(running.id);
    expect(discardJob(db, running.id, at(14))).toBe(false);
    expect(db.select().from(llmJobs).all()).toHaveLength(1);
    const pending = createParseJob(db, { text: "dos", date: "2026-11-12", meal: "cena", now: T0 });
    expect(discardJob(db, pending.id, T0)).toBe(true);
    expect(db.select().from(llmJobs).all()).toHaveLength(1);
  });

  it("descartar con kinds borra solo esos tipos: un id armado a mano no se lleva el resumen pendiente", () => {
    const db = testDb();
    const summary = db
      .insert(llmJobs)
      .values({ kind: "weekly_summary", inputText: "", date: "2026-11-02", meal: "desayuno", status: "pending" })
      .returning()
      .get();
    expect(discardJob(db, summary.id, T0, ["parse_text"])).toBe(false);
    expect(db.select().from(llmJobs).all()).toHaveLength(1);
    const text = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    expect(discardJob(db, text.id, T0, ["parse_text"])).toBe(true);
    expect(discardJob(db, summary.id, T0)).toBe(true); // sin kinds, cualquiera (como hasta ahora)
  });

  it("un running sin novedades hace más de 15 minutos es huérfano y se puede descartar", () => {
    const db = testDb();
    const job = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    const claimed = claimNextJob(db, T0);
    expect(claimed && isOrphanedRunning(claimed, at(15))).toBe(false);
    expect(claimed && isOrphanedRunning(claimed, at(16))).toBe(true);
    expect(discardJob(db, job.id, at(16))).toBe(true);
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });

  it("los errores se recortan y no llevan saltos de línea", () => {
    const db = testDb();
    const job = createParseJob(db, { text: "uno", date: "2026-11-12", meal: "cena", now: T0 });
    failJob(db, job.id, `línea 1\nlínea 2 ${"x".repeat(1000)}`, T0);
    const lastError = db.select().from(llmJobs).get()?.lastError ?? "";
    expect(lastError).not.toContain("\n");
    expect(lastError.length).toBeLessThanOrEqual(500);
  });
});

describe("lecturas para las pantallas", () => {
  it("listOpenJobs y workerSummary miran solo los textos: las sugerencias y los resúmenes van por su lado", () => {
    const db = testDb();
    const text = createParseJob(db, { text: "a", date: "2026-11-12", meal: "cena", now: T0 });
    db.insert(llmJobs)
      .values([
        { kind: "suggest", inputText: "", date: "2026-11-12", meal: "cena", status: "failed" },
        { kind: "weekly_summary", inputText: "", date: "2026-11-12", meal: "desayuno", status: "pending" },
        { kind: "weekly_summary", inputText: "", date: "2026-11-02", meal: "desayuno", status: "done" },
      ])
      .run();
    expect(listOpenJobs(db, "2026-11-12").map((j) => j.id)).toEqual([text.id]);
    expect(workerSummary(db)).toEqual({ lastDoneAt: null, failed: 0, open: 1 });
  });

  it("listOpenJobs: los abiertos y fallados del día, en orden", () => {
    const db = testDb();
    const c = createParseJob(db, { text: "c", date: "2026-11-12", meal: "cena", now: at(-1) });
    completeJob(db, claimNextJob(db, at(-1))!, { items: 1 }, at(-1));
    const a = createParseJob(db, { text: "a", date: "2026-11-12", meal: "cena", now: T0 });
    const b = createParseJob(db, { text: "b", date: "2026-11-12", meal: "almuerzo", now: at(1) });
    createParseJob(db, { text: "otro día", date: "2026-11-11", meal: "cena", now: T0 });
    expect(db.select().from(llmJobs).all().find((j) => j.id === c.id)?.status).toBe("done");
    failJob(db, b.id, "x", at(3));
    expect(listOpenJobs(db, "2026-11-12").map((j) => [j.id, j.status])).toEqual([
      [a.id, "pending"],
      [b.id, "failed"],
    ]);
  });

  it("workerSummary: último job procesado, fallidos y en cola", () => {
    const db = testDb();
    expect(workerSummary(db)).toEqual({ lastDoneAt: null, failed: 0, open: 0 });
    const a = createParseJob(db, { text: "a", date: "2026-11-12", meal: "cena", now: T0 });
    const b = createParseJob(db, { text: "b", date: "2026-11-12", meal: "cena", now: T0 });
    createParseJob(db, { text: "c", date: "2026-11-12", meal: "cena", now: T0 });
    const claimed = claimNextJob(db, T0)!;
    expect(claimed.id).toBe(a.id);
    completeJob(db, claimed, {}, at(5));
    failJob(db, b.id, "x", at(6));
    expect(workerSummary(db)).toEqual({ lastDoneAt: at(5).toISOString(), failed: 1, open: 1 });
  });
});

describe("etiquetas (plan 7)", () => {
  /** Un job label sin foto: acá solo importa la fila. */
  const insertLabel = (db: Db, status: JobStatus = "pending") =>
    db
      .insert(llmJobs)
      .values({
        kind: "label", inputText: "{}", date: "2026-11-12", meal: "colacion", status,
        createdAt: T0.toISOString(), updatedAt: T0.toISOString(), nextAttemptAt: T0.toISOString(),
      })
      .returning()
      .get();

  it("Hoy no las muestra: listOpenJobs es solo del texto libre", () => {
    const db = testDb();
    insertLabel(db);
    insertLabel(db, "failed");
    const text = createParseJob(db, { text: "pan", date: "2026-11-12", meal: "cena", now: T0 });
    expect(listOpenJobs(db, "2026-11-12").map((j) => j.id)).toEqual([text.id]);
  });

  it("una etiqueta fallada no se reintenta (la foto ya no está) y no cuenta entre los fallados de Ajustes", () => {
    const db = testDb();
    const label = insertLabel(db, "failed");
    expect(retryJob(db, label.id, at(1))).toBe(false);
    expect(db.select().from(llmJobs).get()?.status).toBe("failed");
    expect(workerSummary(db).failed).toBe(0);
  });
});
