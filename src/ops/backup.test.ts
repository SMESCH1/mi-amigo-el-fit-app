import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, inTransaction } from "@/db/client";
import { addEntry } from "@/diary/entries";
import { backupDatabase, backupFileName, defaultBackupDir, latestBackupDate, pruneBackups, verifyBackup } from "@/ops/backup";
import { makeFood } from "@/test/factories";

let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), "fit-backup-test-"));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

/** Base en archivo, migrada, con un alimento y una entrada del 2026-11-09. */
function seededDb(file: string) {
  const { db, sqlite } = createDb(file);
  const food = makeFood(db, { name: "Arroz hervido" });
  addEntry(db, { date: "2026-11-09", meal: "almuerzo", foodId: food.id, grams: 150 });
  return { db, sqlite, food };
}

/** Como seededDb, pero con más de 100 páginas: la API de backup copia de a 100 por defecto. */
function bigDb(file: string) {
  const seeded = seededDb(file);
  inTransaction(seeded.db, () => {
    for (let i = 0; i < 3000; i++) makeFood(seeded.db, { name: `Alimento de relleno ${i} ${"x".repeat(100)}` });
  });
  return seeded;
}

describe("backupFileName", () => {
  it("usa la fecha sin guiones", () => {
    expect(backupFileName("2026-11-10")).toBe("fit-20261110.db");
  });
});

describe("backupDatabase", () => {
  it("copia una base en uso con lo último que se escribió, sin archivos de WAL al lado", async () => {
    const source = path.join(tmp, "data", "fit.db");
    const { db, sqlite, food } = seededDb(source);
    addEntry(db, { date: "2026-11-10", meal: "cena", foodId: food.id, grams: 80 });
    const dir = path.join(tmp, "backups");

    const result = await backupDatabase(source, dir, "2026-11-10");
    sqlite.close();

    expect(result.file).toBe(path.join(dir, "fit-20261110.db"));
    expect(result.check).toEqual({ foods: 1, entries: 2, lastEntryDate: "2026-11-10" });
    expect(readdirSync(dir)).toEqual(["fit-20261110.db"]);
  });

  it("copia una base cerrada y reemplaza el backup del mismo día con lo nuevo", async () => {
    const source = path.join(tmp, "fit.db");
    const { db, sqlite, food } = seededDb(source);
    const dir = path.join(tmp, "backups");

    await backupDatabase(source, dir, "2026-11-10");
    addEntry(db, { date: "2026-11-10", meal: "cena", foodId: food.id, grams: 80 });
    sqlite.close();
    const again = await backupDatabase(source, dir, "2026-11-10");

    expect(again.check.entries).toBe(2);
    expect(readdirSync(dir)).toEqual(["fit-20261110.db"]);
  });

  it("termina aunque otra conexión escriba sin parar", async () => {
    const source = path.join(tmp, "fit.db");
    const { db, sqlite, food } = bigDb(source);
    let writing = true;
    let writes = 0;
    const writeLoop = () => {
      if (!writing) return;
      addEntry(db, { date: "2026-11-10", meal: "merienda", foodId: food.id, grams: 10 });
      writes++;
      setImmediate(writeLoop);
    };
    setImmediate(writeLoop);

    const result = await backupDatabase(source, path.join(tmp, "backups"), "2026-11-10");
    writing = false;
    sqlite.close();

    expect(writes).toBeGreaterThan(0);
    expect(result.check.foods).toBe(3001);
  }, 15_000);

  it("borra los restos de una copia cortada de otro día", async () => {
    const source = path.join(tmp, "fit.db");
    seededDb(source).sqlite.close();
    const dir = path.join(tmp, "backups");
    mkdirSync(dir);
    for (const name of ["fit-20261109.db.tmp", "fit-20261109.db.tmp-journal"]) writeFileSync(path.join(dir, name), "x");

    await backupDatabase(source, dir, "2026-11-10");

    expect(readdirSync(dir)).toEqual(["fit-20261110.db"]);
  });

  it("si la copia falla, el backup anterior del mismo día queda intacto", async () => {
    const source = path.join(tmp, "fit.db");
    seededDb(source).sqlite.close();
    const dir = path.join(tmp, "backups");
    await backupDatabase(source, dir, "2026-11-10");

    await expect(backupDatabase(path.join(tmp, "no-existe.db"), dir, "2026-11-10")).rejects.toThrow();

    expect(readdirSync(dir)).toEqual(["fit-20261110.db"]);
    expect(verifyBackup(path.join(dir, "fit-20261110.db")).entries).toBe(1);
  });

  it("falla si la base no existe y no deja ningún archivo", async () => {
    const dir = path.join(tmp, "backups");
    await expect(backupDatabase(path.join(tmp, "no-existe.db"), dir, "2026-11-10")).rejects.toThrow();
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("verifyBackup", () => {
  it("rechaza un archivo que no es una base de SQLite", () => {
    const bad = path.join(tmp, "roto.db");
    writeFileSync(bad, "esto no es una base de SQLite. ".repeat(200));
    expect(() => verifyBackup(bad)).toThrow();
  });
});

describe("pruneBackups", () => {
  it("conserva los últimos 14 días e ignora los demás archivos", () => {
    for (const d of ["20261106", "20261107", "20261119", "20261120"]) writeFileSync(path.join(tmp, `fit-${d}.db`), "");
    writeFileSync(path.join(tmp, "notas.txt"), "");

    expect(pruneBackups(tmp, "2026-11-20", 14)).toEqual(["fit-20261106.db"]);
    expect(readdirSync(tmp).sort()).toEqual(["fit-20261107.db", "fit-20261119.db", "fit-20261120.db", "notas.txt"]);
  });

  it("no falla si la carpeta no existe", () => {
    expect(pruneBackups(path.join(tmp, "nada"), "2026-11-20", 14)).toEqual([]);
  });
});

describe("latestBackupDate", () => {
  it("devuelve la fecha del backup más reciente e ignora los demás archivos", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-ultimo-"));
    try {
      // fit-20261340.db tiene una fecha imposible: se saltea (si no, Ajustes se caía al calcular la antigüedad).
      for (const name of ["fit-20261108.db", "fit-20261110.db", "fit-20261111.db.tmp", "fit-20261340.db", "notas.txt"]) {
        writeFileSync(path.join(dir, name), "");
      }
      expect(latestBackupDate(dir)).toBe("2026-11-10");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("si la carpeta no se puede leer, tira error: no es lo mismo que no tener backups", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-archivo-"));
    try {
      const notADir = path.join(dir, "backups");
      writeFileSync(notADir, "");
      expect(() => latestBackupDate(notADir)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sin carpeta o sin backups, null", () => {
    expect(latestBackupDate(path.join(os.tmpdir(), "no-existe-fit-backups"))).toBeNull();
    const dir = mkdtempSync(path.join(os.tmpdir(), "fit-vacio-"));
    try {
      expect(latestBackupDate(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("defaultBackupDir", () => {
  it("BACKUP_DIR manda; si no, backups/ al lado de la base", () => {
    try {
      vi.stubEnv("BACKUP_DIR", "/x/backups");
      expect(defaultBackupDir()).toBe("/x/backups");
      vi.stubEnv("BACKUP_DIR", "");
      vi.stubEnv("DATABASE_PATH", "/data/fit.db");
      expect(defaultBackupDir()).toBe(path.join("/data", "backups"));
      vi.stubEnv("DATABASE_PATH", "");
      expect(defaultBackupDir()).toBe(path.join(process.cwd(), "data", "backups"));
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
