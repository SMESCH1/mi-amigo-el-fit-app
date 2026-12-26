import "server-only";
import { count } from "drizzle-orm";
import type { Db } from "@/db/client";
import { savedMeals, type FoodSource } from "@/db/schema";
import { getSavedMeal } from "@/diary/saved-meals";
import { countOwnFoods, foodUsage, isOwnFood, listOwnFoods, type FoodUsage } from "@/foods/own";
import { getFood, listAliases, listServings } from "@/foods/repo";
import { addDays, daysBetween, isIsoDate } from "@/lib/dates";
import { listLearnedAliases, type LearnedAliasRow } from "@/llm/corrections";
import { workerSummary } from "@/llm/jobs";
import type { Macros } from "@/nutrition/macros";
import { latestBackupDate } from "@/ops/backup";
import { getReminderSettings, REMINDER_KINDS, REMINDERS, type ReminderKind } from "@/push/reminders";
import { countPushSubscriptions } from "@/push/subscriptions";
import { toFoodHit, type FoodHit, type SavedMealOption } from "@/ui/view-models/agregar";
import { readHeartbeat } from "@/worker/heartbeat";

/** Último backup en la carpeta del servidor. "unreadable" no es lo mismo que "none": hay que revisar los permisos. */
export type BackupStatus = { status: "ok"; date: string; ageDays: number } | { status: "none" } | { status: "unreadable" };

export type WorkerStatus = {
  /** null si el worker nunca escribió el latido (todavía no arrancó). */
  heartbeat: { at: string; minutesAgo: number; model: string | null; claudeVersion: string | null } | null;
  /** Días hasta que vence el token (dura un año desde CLAUDE_TOKEN_EMITIDO), o null si no se sabe. */
  tokenExpiresInDays: number | null;
  lastDoneAt: string | null;
  failed: number;
  open: number;
};

/** Un interruptor de Ajustes > Avisos. */
export type ReminderDto = { kind: ReminderKind; label: string; detail: string; enabled: boolean };
/** Qué avisos mandar y cuántos equipos están registrados. Los endpoints no salen del servidor. */
export type AvisosView = { reminders: ReminderDto[]; devices: number };

export type AjustesView = {
  ownFoods: number;
  savedMeals: number;
  /** Los nombres aprendidos de ARGENFOODS y Open Food Facts (plan 9, H13). */
  learnedAliases: number;
  backup: BackupStatus;
  worker: WorkerStatus;
  avisos: AvisosView;
};

export type OwnFoodView = {
  id: number;
  name: string;
  brand: string | null;
  per100g: Macros;
  defaultServingG: number | null;
  source: FoodSource;
  verified: boolean;
  servings: { id: number; label: string; grams: number }[];
  aliases: string[];
  usage: FoodUsage;
};

function backupStatus(backupDir: string, today: string): BackupStatus {
  try {
    const date = latestBackupDate(backupDir);
    return date ? { status: "ok", date, ageDays: daysBetween(date, today) } : { status: "none" };
  } catch (err) {
    console.error("[ajustes] no se pudo leer la carpeta de backups", err);
    return { status: "unreadable" };
  }
}

function workerStatus(db: Db, today: string, heartbeatPath: string, now: Date): WorkerStatus {
  const beat = readHeartbeat(heartbeatPath);
  const tokenIssued = beat?.tokenIssued && isIsoDate(beat.tokenIssued) ? beat.tokenIssued : null;
  return {
    heartbeat: beat
      ? {
          at: beat.at,
          minutesAgo: Math.max(0, Math.floor((now.getTime() - Date.parse(beat.at)) / 60_000)),
          model: beat.model,
          claudeVersion: beat.claudeVersion,
        }
      : null,
    tokenExpiresInDays: tokenIssued ? daysBetween(today, addDays(tokenIssued, 365)) : null,
    ...workerSummary(db),
  };
}

function avisosView(db: Db): AvisosView {
  const enabled = getReminderSettings(db);
  return {
    reminders: REMINDER_KINDS.map((kind) => ({ kind, label: REMINDERS[kind].label, detail: REMINDERS[kind].detail, enabled: enabled[kind] })),
    devices: countPushSubscriptions(db),
  };
}

export function getAjustesView(db: Db, today: string, backupDir: string, heartbeatPath: string, now: Date = new Date()): AjustesView {
  return {
    ownFoods: countOwnFoods(db),
    savedMeals: db.select({ n: count() }).from(savedMeals).get()?.n ?? 0,
    learnedAliases: listLearnedAliases(db).length,
    backup: backupStatus(backupDir, today),
    worker: workerStatus(db, today, heartbeatPath, now),
    avisos: avisosView(db),
  };
}

/** Ajustes > Nombres aprendidos (plan 9, H13): cada nombre con su alimento, para borrarlo. */
export function listLearnedAliasRows(db: Db): LearnedAliasRow[] {
  return listLearnedAliases(db);
}

/** Filas de la lista de alimentos propios: lo mismo que muestra la búsqueda. */
export function listOwnFoodRows(db: Db): FoodHit[] {
  return listOwnFoods(db).map(toFoodHit);
}

/** null si no existe o no es propio: los de ARGENFOODS no se editan desde la app. */
export function getOwnFoodView(db: Db, id: number): OwnFoodView | null {
  const food = getFood(db, id);
  if (!food || !isOwnFood(food)) return null;
  return {
    id: food.id,
    name: food.name,
    brand: food.brand,
    per100g: { kcal: food.kcal, proteinG: food.proteinG, carbsG: food.carbsG, fatG: food.fatG },
    defaultServingG: food.defaultServingG,
    source: food.source,
    verified: food.verified,
    servings: listServings(db, food.id).map((s) => ({ id: s.id, label: s.label, grams: s.grams })),
    aliases: listAliases(db, food.id),
    usage: foodUsage(db, food.id),
  };
}

export function getSavedMealView(db: Db, id: number): SavedMealOption | null {
  const meal = getSavedMeal(db, id);
  if (!meal) return null;
  return { id: meal.id, name: meal.name, items: meal.items.map((i) => ({ name: i.foodName, grams: i.grams })) };
}
