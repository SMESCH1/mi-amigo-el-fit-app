import { describe, expect, it } from "vitest";
import { appSettings } from "@/db/schema";
import { getSetting, setSetting, takeSetting, type SettingKey } from "@/settings/store";
import { testDb } from "@/test/db";

describe("ajustes clave-valor", () => {
  it("lee, escribe y pisa", () => {
    const db = testDb();
    expect(getSetting(db, "aviso.agua")).toBeNull();
    setSetting(db, "aviso.agua", "1", new Date("2026-11-12T15:00:00.000Z"));
    setSetting(db, "aviso.agua", "0", new Date("2026-11-12T16:00:00.000Z"));
    expect(getSetting(db, "aviso.agua")).toBe("0");
    expect(db.select().from(appSettings).all()).toEqual([{ key: "aviso.agua", value: "0", updatedAt: "2026-11-12T16:00:00.000Z" }]);
  });

  it("takeSetting borra solo si el valor sigue siendo el mismo", () => {
    const db = testDb();
    setSetting(db, "aviso.prueba", "a");
    expect(takeSetting(db, "aviso.prueba", "b")).toBe(false);
    expect(takeSetting(db, "aviso.prueba", "a")).toBe(true);
    expect(takeSetting(db, "aviso.prueba", "a")).toBe(false);
    expect(getSetting(db, "aviso.prueba")).toBeNull();
  });

  it("una clave fuera de la lista tira, sin repetirla en el mensaje", () => {
    const db = testDb();
    const bad = "clave.rara" as SettingKey;
    expect(() => getSetting(db, bad)).toThrow("Ajuste inválido");
    expect(() => setSetting(db, bad, "1")).toThrow("Ajuste inválido");
    expect(() => takeSetting(db, bad, "1")).toThrow("Ajuste inválido");
    expect(() => setSetting(db, bad, "1")).not.toThrow(/clave\.rara/);
    expect(db.select().from(appSettings).all()).toEqual([]);
  });

  it("un valor de más de 200 caracteres tira", () => {
    const db = testDb();
    expect(() => setSetting(db, "aviso.agua", "x".repeat(201))).toThrow("Ajuste inválido");
    expect(() => takeSetting(db, "aviso.agua", "x".repeat(201))).toThrow("Ajuste inválido");
    setSetting(db, "aviso.agua", "x".repeat(200));
    expect(getSetting(db, "aviso.agua")).toHaveLength(200);
  });
});
