import type { Db } from "@/db/client";
import { getSetting, setSetting, takeSetting, type SettingKey } from "@/settings/store";

export const REMINDER_KINDS = ["almuerzo", "cena", "agua", "peso", "resumen"] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export type ReminderDefinition = {
  label: string;
  /** Cuándo y con qué condición, para Ajustes. */
  detail: string;
  /** El usuario eligió los prendidos el 2026-11-12. El de pesarse existe, pero viene apagado. */
  defaultOn: boolean;
  /** Minutos desde la medianoche, hora argentina. null: sale al terminar el resumen, no a una hora fija. */
  at: number | null;
};

export const REMINDERS: Record<ReminderKind, ReminderDefinition> = {
  almuerzo: { label: "Almuerzo sin registrar", detail: "A las 15:00, si no cargaste el almuerzo", defaultOn: true, at: 15 * 60 },
  cena: { label: "Cena sin registrar", detail: "A las 22:30, si no cargaste la cena", defaultOn: true, at: 22 * 60 + 30 },
  agua: { label: "Agua", detail: "A las 18:00, si vas por debajo de la mitad de la meta", defaultOn: true, at: 18 * 60 },
  peso: { label: "Pesarse", detail: "A las 9:00, si tu último peso tiene más de 3 días", defaultOn: false, at: 9 * 60 },
  resumen: { label: "Resumen semanal listo", detail: "Los lunes, cuando está listo", defaultOn: true, at: null },
};

/** Los tipos de plantilla hacen que el compilador exija que `aviso.<kind>` esté en SETTING_KEYS. */
const settingKey = (kind: ReminderKind): SettingKey => `aviso.${kind}`;

/** Qué avisos mandar. Sin fila en app_settings, el valor por defecto. */
export function getReminderSettings(db: Db): Record<ReminderKind, boolean> {
  const entries = REMINDER_KINDS.map((kind) => {
    const value = getSetting(db, settingKey(kind));
    return [kind, value === null ? REMINDERS[kind].defaultOn : value === "1"] as const;
  });
  return Object.fromEntries(entries) as Record<ReminderKind, boolean>;
}

export function setReminderEnabled(db: Db, kind: ReminderKind, enabled: boolean, now: Date = new Date()): void {
  if (!(REMINDER_KINDS as readonly string[]).includes(kind)) throw new Error(`Aviso inválido: ${kind}`);
  setSetting(db, settingKey(kind), enabled ? "1" : "0", now);
}

export const TEST_PUSH_KEY: SettingKey = "aviso.prueba";
/** Un pedido viejo (el worker estaba caído) no se manda: el usuario ya no lo está esperando. */
const TEST_PUSH_MAX_AGE_MS = 10 * 60_000;

/** "Mandar un aviso de prueba": la app deja el pedido y lo manda el worker, que es el que tiene la clave privada. */
export function requestTestPush(db: Db, now: Date = new Date()): void {
  setSetting(db, TEST_PUSH_KEY, now.toISOString(), now);
}

/** Toma el pedido pendiente, si hay. true si hay que mandar el aviso. */
export function takeTestPushRequest(db: Db, now: Date = new Date()): boolean {
  const requested = getSetting(db, TEST_PUSH_KEY);
  if (requested === null || !takeSetting(db, TEST_PUSH_KEY, requested)) return false;
  const age = now.getTime() - Date.parse(requested);
  return Number.isFinite(age) && age <= TEST_PUSH_MAX_AGE_MS;
}
