import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { appSettings } from "@/db/schema";

/** Las únicas claves de app_settings. Agregar una acá es una decisión, no un efecto de pasar un string. */
export const SETTING_KEYS = ["aviso.almuerzo", "aviso.cena", "aviso.agua", "aviso.peso", "aviso.resumen", "aviso.prueba"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
const MAX_VALUE_LENGTH = 200;

function assertKey(key: string): void {
  if (!(SETTING_KEYS as readonly string[]).includes(key)) throw new Error("Ajuste inválido");
}

function assertValue(value: string): void {
  if (value.length > MAX_VALUE_LENGTH) throw new Error("Ajuste inválido");
}

/** Ajustes clave-valor de la app (plan 6). Las claves salen de SETTING_KEYS; src/push/reminders.ts las deriva. */
export function getSetting(db: Db, key: SettingKey): string | null {
  assertKey(key);
  return db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key)).get()?.value ?? null;
}

export function setSetting(db: Db, key: SettingKey, value: string, now: Date = new Date()): void {
  assertKey(key);
  assertValue(value);
  const values = { value, updatedAt: now.toISOString() };
  db.insert(appSettings)
    .values({ key, ...values })
    .onConflictDoUpdate({ target: appSettings.key, set: values })
    .run();
}

/** Borra la clave solo si todavía vale `value`: si dos procesos la toman a la vez, gana uno solo. */
export function takeSetting(db: Db, key: SettingKey, value: string): boolean {
  assertKey(key);
  assertValue(value);
  return db.delete(appSettings).where(and(eq(appSettings.key, key), eq(appSettings.value, value))).run().changes > 0;
}
