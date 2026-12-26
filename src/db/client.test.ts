import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb, type Db } from "@/db/client";
import { diaryEntries, foodAliases, foods, foodServings, llmJobs } from "@/db/schema";
import { testDb } from "@/test/db";

const base = { source: "custom" as const, kcal: 100, proteinG: 1, carbsG: 20, fatG: 1 };

function ftsIds(db: Db, match: string): number[] {
  return db
    .all<{ food_id: number }>(sql`SELECT food_id FROM foods_fts WHERE foods_fts MATCH ${match}`)
    .map((r) => r.food_id);
}

describe("db", () => {
  it("aplica las migraciones y crea todas las tablas", () => {
    const db = testDb();
    const tables = db
      .all<{ name: string }>(sql`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .map((r) => r.name);
    expect(tables).toEqual(
      expect.arrayContaining([
        "foods", "food_servings", "food_aliases", "diary_entries", "saved_meals",
        "saved_meal_items", "llm_jobs", "profile", "goals", "water_entries",
        "body_weights", "body_measurements", "off_cache", "foods_fts",
        "weekly_summaries", "scheduled_runs", "push_subscriptions", "app_settings",
      ]),
    );
  });

  it("indexa nombre y marca sin acentos", () => {
    const db = testDb();
    const f = db.insert(foods).values({ ...base, name: "Limón", brand: "Citrícola" }).returning().get();
    expect(ftsIds(db, '"limon"*')).toEqual([f.id]);
    expect(ftsIds(db, '"citricola"*')).toEqual([f.id]);
  });

  it("reindexa al cambiar el nombre y al agregar o borrar alias", () => {
    const db = testDb();
    const f = db.insert(foods).values({ ...base, name: "Palta" }).returning().get();
    db.insert(foodAliases).values({ foodId: f.id, alias: "aguacate" }).run();
    expect(ftsIds(db, '"aguacate"*')).toEqual([f.id]);

    db.update(foods).set({ name: "Palta Hass" }).where(eq(foods.id, f.id)).run();
    expect(ftsIds(db, '"hass"*')).toEqual([f.id]);
    expect(ftsIds(db, '"aguacate"*')).toEqual([f.id]);

    db.delete(foodAliases).where(eq(foodAliases.foodId, f.id)).run();
    expect(ftsIds(db, '"aguacate"*')).toEqual([]);
    expect(ftsIds(db, '"palta"*')).toEqual([f.id]);
  });

  it("saca del índice el alimento borrado", () => {
    const db = testDb();
    const f = db.insert(foods).values({ ...base, name: "Pomelo" }).returning().get();
    db.delete(foods).where(eq(foods.id, f.id)).run();
    expect(ftsIds(db, '"pomelo"*')).toEqual([]);
  });

  it("saca del índice un alimento borrado que tenía alias", () => {
    const db = testDb();
    const f = db.insert(foods).values({ ...base, name: "Palta" }).returning().get();
    db.insert(foodAliases).values({ foodId: f.id, alias: "aguacate" }).run();
    db.delete(foods).where(eq(foods.id, f.id)).run();
    expect(ftsIds(db, '"aguacate"*')).toEqual([]);
    expect(ftsIds(db, '"palta"*')).toEqual([]);
  });

  it("reindexa al editar un alias", () => {
    const db = testDb();
    const f = db.insert(foods).values({ ...base, name: "Palta" }).returning().get();
    db.insert(foodAliases).values({ foodId: f.id, alias: "aguacate" }).run();
    db.update(foodAliases).set({ alias: "avocado" }).where(eq(foodAliases.foodId, f.id)).run();
    expect(ftsIds(db, '"avocado"*')).toEqual([f.id]);
    expect(ftsIds(db, '"aguacate"*')).toEqual([]);
  });
});

describe("claves foráneas", () => {
  it("no deja borrar un alimento usado en el diario", () => {
    const db = testDb();
    const f = db.insert(foods).values({ ...base, name: "Arroz" }).returning().get();
    db.insert(diaryEntries)
      .values({ date: "2026-11-10", meal: "almuerzo", foodId: f.id, grams: 100, kcal: 100, proteinG: 1, carbsG: 20, fatG: 1 })
      .run();
    expect(() => db.delete(foods).where(eq(foods.id, f.id)).run()).toThrow(/FOREIGN KEY/);
  });

  it("borra en cascada alias y porciones", () => {
    const db = testDb();
    const f = db.insert(foods).values({ ...base, name: "Empanada" }).returning().get();
    db.insert(foodAliases).values({ foodId: f.id, alias: "empa" }).run();
    db.insert(foodServings).values({ foodId: f.id, label: "1 unidad", grams: 120 }).run();
    db.delete(foods).where(eq(foods.id, f.id)).run();
    expect(db.select().from(foodAliases).all()).toEqual([]);
    expect(db.select().from(foodServings).all()).toEqual([]);
  });

  it("al borrar un job, la entrada del diario queda sin job", () => {
    const db = testDb();
    const f = db.insert(foods).values({ ...base, name: "Empanada" }).returning().get();
    const job = db
      .insert(llmJobs)
      .values({ kind: "parse_text", inputText: "2 empanadas", date: "2026-11-10", meal: "cena" })
      .returning()
      .get();
    const entry = db
      .insert(diaryEntries)
      .values({ date: "2026-11-10", meal: "cena", foodId: f.id, grams: 240, kcal: 240, proteinG: 2, carbsG: 48, fatG: 2, llmJobId: job.id })
      .returning()
      .get();
    db.delete(llmJobs).where(eq(llmJobs.id, job.id)).run();
    expect(db.select().from(diaryEntries).where(eq(diaryEntries.id, entry.id)).get()?.llmJobId).toBeNull();
  });
});

describe("createDb", () => {
  it("en un archivo: crea la carpeta, usa WAL y reabre sin volver a migrar", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-"));
    try {
      const file = path.join(dir, "sub", "fit.db");
      const first = createDb(file);
      expect(first.sqlite.pragma("journal_mode", { simple: true })).toBe("wal");
      first.db.insert(foods).values({ ...base, name: "Arroz" }).run();
      first.sqlite.close();
      const second = createDb(file);
      expect(second.db.select().from(foods).all()).toHaveLength(1);
      expect(second.sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
      second.sqlite.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("con runMigrations: false no crea tablas pero activa las claves foráneas", () => {
    const { sqlite } = createDb(":memory:", { runMigrations: false });
    expect(sqlite.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'foods'").get()).toEqual({ n: 0 });
    expect(sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
  });
});

describe("getDb", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    delete (globalThis as { __miAmigoElFitDb?: unknown }).__miAmigoElFitDb;
  });

  it("reusa la conexión aunque el módulo se vuelva a evaluar (HMR de next dev)", async () => {
    vi.stubEnv("DATABASE_PATH", ":memory:");
    const first = (await import("@/db/client")).getDb();
    vi.resetModules();
    const second = (await import("@/db/client")).getDb();
    expect(second).toBe(first);
  });
});
