import { eq } from "drizzle-orm";
import { latestWeight } from "@/body/service";
import { inTransaction, type Db } from "@/db/client";
import { scheduledRuns, type Meal } from "@/db/schema";
import { listDay } from "@/diary/entries";
import { addDays, daysBetween, timeAR, type TimeAR } from "@/lib/dates";
import { deleteStaleGoalsChat } from "@/llm/goals-chat";
import { listOpenJobs } from "@/llm/jobs";
import { deleteStaleSuggestJobs } from "@/llm/suggest";
import { createWeeklySummaryJob } from "@/llm/weekly-summary";
import { getGoalsForDate } from "@/profile/service";
import { getReminderSettings, REMINDERS, takeTestPushRequest, type ReminderKind } from "@/push/reminders";
import { sendToAll, type PushMessage, type PushSender } from "@/push/send";
import { countPushSubscriptions } from "@/push/subscriptions";
import { formatInt, formatShortDate } from "@/ui/format";
import { agregarHref } from "@/ui/params";
import { waterTotal } from "@/water/service";

/** Si el worker estuvo caído, un aviso se manda igual dentro de las 2 horas siguientes a su hora; después, se saltea. */
export const REMINDER_WINDOW_MINUTES = 120;
/** El resumen de la semana anterior, desde el lunes a esta hora (hora argentina). */
const SUMMARY_FROM_HOUR = 8;
const DAY_MINUTES = 24 * 60;

export type SchedulerDeps = {
  /** null sin claves VAPID: no hay avisos, pero el resumen y la limpieza corren igual. */
  push: PushSender | null;
  log: (message: string) => void;
};

/**
 * Reclama una tarea: true solo la primera vez para esa clave (INSERT … ON CONFLICT DO NOTHING, el INSERT OR IGNORE de
 * Drizzle limitado a la clave única). Se reclama antes de hacerla: si el worker se corta a la mitad, la tarea se pierde,
 * pero nunca corre dos veces (ADR-0008).
 */
export function claimRun(db: Db, key: string, now: Date): boolean {
  return db.insert(scheduledRuns).values({ key, ranAt: now.toISOString() }).onConflictDoNothing().run().changes > 0;
}

function noteRun(db: Db, key: string, result: string): void {
  db.update(scheduledRuns).set({ result }).where(eq(scheduledRuns.key, key)).run();
}

/** Las fechas cuyo aviso de las `at` (minutos desde la medianoche) está dentro de su ventana. La de las 22:30 cruza la medianoche. */
export function dueDates(at: number, t: TimeAR, windowMinutes = REMINDER_WINDOW_MINUTES): string[] {
  const minutes = t.hour * 60 + t.minute;
  const inWindow = (elapsed: number) => elapsed >= 0 && elapsed < windowMinutes;
  const dates: string[] = [];
  if (inWindow(minutes - at)) dates.push(t.date);
  if (inWindow(minutes + DAY_MINUTES - at)) dates.push(addDays(t.date, -1));
  return dates;
}

/** El lunes de la semana anterior: desde el lunes a las 8 y hasta el domingo. El lunes antes de las 8, ninguna. */
export function weekToSummarize(t: TimeAR): string | null {
  if (t.weekday === 1 && t.hour < SUMMARY_FROM_HOUR) return null;
  return addDays(t.date, -(t.weekday - 1) - 7);
}

type TimedReminder = Exclude<ReminderKind, "resumen">;
const TIMED_REMINDERS: TimedReminder[] = ["almuerzo", "cena", "agua", "peso"];

/** Sin entradas en esa comida y sin un texto para ella esperando o corriendo. */
function mealMissing(db: Db, date: string, meal: Meal): boolean {
  if (listDay(db, date).some((entry) => entry.meal === meal)) return false;
  return !listOpenJobs(db, date).some((job) => job.meal === meal && (job.status === "pending" || job.status === "running"));
}

/** El aviso para esa fecha, o null si no hace falta mandarlo. */
export function reminderMessage(db: Db, kind: TimedReminder, date: string): PushMessage | null {
  switch (kind) {
    case "almuerzo":
      return mealMissing(db, date, "almuerzo")
        ? { title: "¿Qué almorzaste?", body: "Todavía no registraste el almuerzo.", url: agregarHref(date, "almuerzo"), tag: "aviso-almuerzo" }
        : null;
    case "cena":
      return mealMissing(db, date, "cena")
        ? { title: "¿Qué cenaste?", body: "Todavía no registraste la cena.", url: agregarHref(date, "cena"), tag: "aviso-cena" }
        : null;
    case "agua": {
      const goal = getGoalsForDate(db, date)?.waterMl ?? 0;
      if (goal <= 0) return null;
      const total = waterTotal(db, date);
      return total < goal / 2 ? { title: "Agua", body: `Llevás ${formatInt(total)} de ${formatInt(goal)} ml.`, url: "/", tag: "aviso-agua" } : null;
    }
    case "peso": {
      const last = latestWeight(db, date);
      if (last && daysBetween(last.date, date) <= 3) return null;
      const body = last ? `Tu último peso es del ${formatShortDate(last.date)}.` : "Todavía no registraste tu peso.";
      return { title: "Pesarse", body, url: "/progreso", tag: "aviso-peso" };
    }
  }
}

export const SUMMARY_READY: PushMessage = {
  title: "Tu resumen de la semana está listo",
  body: "Miralo en Progreso.",
  url: "/progreso",
  tag: "aviso-resumen",
};
const TEST_MESSAGE: PushMessage = { title: "Aviso de prueba", body: "Si ves esto, los avisos andan.", url: "/ajustes", tag: "aviso-prueba" };

/**
 * Las tareas programadas del worker (ADR-0008). Corre en cada vuelta del ciclo y depende solo de `now`:
 * 1. el job del resumen de la semana anterior, una vez por semana;
 * 2. una limpieza por día: las sugerencias de días anteriores y la charla de metas que empezó hace más de 30 días;
 * 3. con claves VAPID, el aviso de prueba pedido desde Ajustes y los avisos con hora.
 * Cada tarea va en su propio try/catch: una rota no frena a las demás. Al final, si alguna tiró, sale un solo error con
 * todos. Devuelve las claves que reclamó.
 */
export async function runScheduler(db: Db, now: Date, deps: SchedulerDeps): Promise<string[]> {
  const t = timeAR(now);
  const ran: string[] = [];
  const errors: string[] = [];
  const attempt = async <T>(task: string, fn: () => T | Promise<T>): Promise<T | undefined> => {
    try {
      return await fn();
    } catch (err) {
      errors.push(`${task}: ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`);
      return undefined;
    }
  };

  const week = weekToSummarize(t);
  if (week) {
    await attempt("resumen", () => {
      const key = `resumen:${week}`;
      // Reclamar y crear el job juntos: si crear falla, la semana no queda reclamada sin resumen.
      const job = inTransaction(db, () => (claimRun(db, key, now) ? createWeeklySummaryJob(db, week, now) : null));
      if (!job) return;
      noteRun(db, key, `job ${job.id}`);
      deps.log(`resumen de la semana del ${week}: job ${job.id}`);
      ran.push(key);
    });
  }

  await attempt("limpieza", () => {
    const key = `limpieza:${t.date}`;
    if (!claimRun(db, key, now)) return;
    ran.push(key);
    const suggestions = deleteStaleSuggestJobs(db, t.date);
    const chat = deleteStaleGoalsChat(db, t.date, now);
    noteRun(db, key, `${suggestions} sugerencia(s) vieja(s), ${chat} mensaje(s) de una charla de metas vencida`);
  });

  const push = deps.push;
  if (push) {
    await attempt("aviso de prueba", async () => {
      if (!takeTestPushRequest(db, now)) return;
      const result = await sendToAll(db, push, TEST_MESSAGE, deps.log);
      deps.log(`aviso de prueba: enviado a ${result.sent}`);
    });

    // Sin equipos registrados no se reclama nada: si el usuario activa los avisos dentro de la ventana, el de hoy llega.
    const enabled = await attempt("avisos", () => (countPushSubscriptions(db) > 0 ? getReminderSettings(db) : null));
    for (const kind of TIMED_REMINDERS) {
      const at = REMINDERS[kind].at;
      if (!enabled?.[kind] || at === null) continue;
      for (const date of dueDates(at, t)) {
        await attempt(`aviso ${kind} del ${date}`, async () => {
          const key = `aviso:${kind}:${date}`;
          if (!claimRun(db, key, now)) return;
          ran.push(key);
          const message = reminderMessage(db, kind, date);
          if (!message) {
            noteRun(db, key, "no hacía falta");
            return;
          }
          const result = await sendToAll(db, push, message, deps.log);
          noteRun(db, key, `enviado a ${result.sent}`);
          deps.log(`aviso ${kind} del ${date}: enviado a ${result.sent}`);
        });
      }
    }
  }

  if (errors.length > 0) throw new Error(errors.join("; "));
  return ran;
}

/** "Tu resumen de la semana está listo" (plan 6): una vez por semana, al terminar el job, si el aviso está prendido. */
export async function notifyWeeklySummary(db: Db, now: Date, deps: SchedulerDeps, weekStart: string): Promise<boolean> {
  if (!deps.push || !getReminderSettings(db).resumen || countPushSubscriptions(db) === 0) return false;
  const key = `aviso:resumen:${weekStart}`;
  if (!claimRun(db, key, now)) return false;
  const result = await sendToAll(db, deps.push, SUMMARY_READY, deps.log);
  noteRun(db, key, `enviado a ${result.sent}`);
  deps.log(`aviso del resumen del ${weekStart}: enviado a ${result.sent}`);
  return true;
}
