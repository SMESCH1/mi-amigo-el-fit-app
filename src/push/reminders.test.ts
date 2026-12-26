import { describe, expect, it } from "vitest";
import {
  getReminderSettings, REMINDERS, requestTestPush, setReminderEnabled, takeTestPushRequest, type ReminderKind,
} from "@/push/reminders";
import { testDb } from "@/test/db";

const T0 = new Date("2026-11-12T15:00:00.000Z");

describe("avisos", () => {
  it("por defecto: almuerzo, cena, agua y resumen prendidos; pesarse apagado", () => {
    expect(getReminderSettings(testDb())).toEqual({ almuerzo: true, cena: true, agua: true, peso: false, resumen: true });
  });

  it("se prenden y apagan de a uno", () => {
    const db = testDb();
    setReminderEnabled(db, "peso", true);
    setReminderEnabled(db, "agua", false);
    expect(getReminderSettings(db)).toEqual({ almuerzo: true, cena: true, agua: false, peso: true, resumen: true });
  });

  it("un aviso desconocido no se guarda", () => {
    expect(() => setReminderEnabled(testDb(), "siesta" as ReminderKind, true)).toThrow("Aviso inválido: siesta");
  });

  it("las horas van en minutos desde la medianoche, hora argentina", () => {
    expect([REMINDERS.almuerzo.at, REMINDERS.cena.at, REMINDERS.agua.at, REMINDERS.peso.at, REMINDERS.resumen.at]).toEqual([
      900, 1350, 1080, 540, null,
    ]);
  });
});

describe("aviso de prueba", () => {
  it("el pedido se toma una sola vez", () => {
    const db = testDb();
    expect(takeTestPushRequest(db, T0)).toBe(false);
    requestTestPush(db, T0);
    expect(takeTestPushRequest(db, new Date(T0.getTime() + 5_000))).toBe(true);
    expect(takeTestPushRequest(db, new Date(T0.getTime() + 6_000))).toBe(false);
  });

  it("uno de hace más de 10 minutos se descarta (el worker estaba caído)", () => {
    const db = testDb();
    requestTestPush(db, T0);
    expect(takeTestPushRequest(db, new Date(T0.getTime() + 11 * 60_000))).toBe(false);
    expect(takeTestPushRequest(db, new Date(T0.getTime() + 11 * 60_000))).toBe(false);
  });
});
