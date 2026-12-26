import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDb } from "@/db/client";
import { makeFood } from "@/test/factories";

const DIR = path.resolve("drizzle");
const FTS_TRIGGERS = [
  "foods_fts_ai", "foods_fts_au", "foods_fts_ad", "food_aliases_fts_ai", "food_aliases_fts_au", "food_aliases_fts_ad",
];
/** DDL sobre foods o food_aliases. drizzle-kit las recrea como __new_* para cambiar un tipo, un default o una FK. */
const TOUCHES_FTS_TABLES = /\b(CREATE|DROP|ALTER)\s+TABLE\s+[`"]?(__new_)?(foods|food_aliases)[`"]?[\s(;]/i;
const migrations = readdirSync(DIR).filter((file) => file.endsWith(".sql") && file !== "0000_init.sql");

describe("migraciones", () => {
  // Regla del proyecto: una migración que recree foods o food_aliases tiene que volver a crear los 6 triggers de foods_fts.
  it.each(migrations)("%s no deja a foods_fts sin sus triggers", (file) => {
    const sql = readFileSync(path.join(DIR, file), "utf8");
    if (!TOUCHES_FTS_TABLES.test(sql)) return;
    for (const trigger of FTS_TRIGGERS) {
      expect(sql, `${file} recrea foods o food_aliases sin CREATE TRIGGER ${trigger}`).toMatch(
        new RegExp(`CREATE\\s+TRIGGER\\s+[\`"]?${trigger}[\`"]?[\\s(]`, "i"),
      );
    }
    expect(sql, `${file} recrea foods o food_aliases sin reconstruir foods_fts`).toMatch(/INSERT INTO [`"]?foods_fts/i);
  });

  it("la del plan 6 crea las cuatro tablas y no toca foods ni food_aliases", () => {
    const sql = readFileSync(path.join(DIR, "0002_asistente.sql"), "utf8");
    for (const table of ["weekly_summaries", "scheduled_runs", "push_subscriptions", "app_settings"]) {
      expect(sql).toContain(`CREATE TABLE \`${table}\``);
    }
    expect(sql).not.toMatch(/`foods`|`food_aliases`|`llm_jobs`/);
  });

  it("la del plan 10 crea el vocabulario de foods_fts y no toca foods, food_aliases ni los triggers", () => {
    const file = migrations.find((f) => /^\d{4}_foods_fts_vocab\.sql$/.test(f));
    expect(file, "falta la migración foods_fts_vocab").toBeDefined();
    const sql = readFileSync(path.join(DIR, file as string), "utf8");
    expect(sql).toMatch(/CREATE VIRTUAL TABLE `foods_fts_vocab` USING fts5vocab\(`foods_fts`, 'row'\)/);
    expect(sql).not.toMatch(/`foods`|`food_aliases`|TRIGGER/);
  });

  it("la del plan 10, sobre una base con alimentos, ve al instante las palabras que ya había (H26)", () => {
    const { db, sqlite } = createDb(":memory:");
    sqlite.exec("DROP TABLE foods_fts_vocab");
    makeFood(db, { name: "Kinoto en almíbar" });
    makeFood(db, { name: "Mburucuyá maduro" });
    const file = migrations.find((f) => /^\d{4}_foods_fts_vocab\.sql$/.test(f));
    sqlite.exec(readFileSync(path.join(DIR, file as string), "utf8"));
    const terms = sqlite.prepare("SELECT term FROM foods_fts_vocab").pluck().all();
    expect(terms).toEqual(expect.arrayContaining(["kinoto", "almibar", "mburucuya", "maduro"]));
  });
});
