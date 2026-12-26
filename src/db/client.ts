import { mkdirSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";

export type CreateDbOptions = {
  /** Solo la app migra. El worker abre la base con runMigrations: false (plan 5). */
  runMigrations?: boolean;
};

/** Abre la base, activa WAL y claves foráneas, y por defecto aplica las migraciones pendientes. */
export function createDb(file: string, { runMigrations = true }: CreateDbOptions = {}) {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("journal_mode = WAL");
  const db = drizzle(sqlite, { schema });
  if (runMigrations) {
    // Una migración que recrea una tabla (DROP + RENAME) con las FK activas borraría en cascada
    // alias y porciones. Se migra con las FK apagadas y después se verifica la integridad.
    sqlite.pragma("foreign_keys = OFF");
    migrate(db, { migrationsFolder: process.env.MIGRATIONS_DIR || path.join(process.cwd(), "drizzle") });
    const violations = sqlite.pragma("foreign_key_check") as unknown[];
    if (violations.length > 0) {
      throw new Error(`La migración dejó claves foráneas rotas: ${JSON.stringify(violations)}`);
    }
  }
  sqlite.pragma("foreign_keys = ON");
  return { db, sqlite };
}

export type Db = ReturnType<typeof createDb>["db"];

/** Corre `fn` en una transacción de SQLite. Si se anida dentro de otra, usa un savepoint. */
export function inTransaction<T>(db: Db, fn: () => T): T {
  // IMMEDIATE: toma el lock de escritura al empezar y respeta busy_timeout. Una diferida que lee antes de
  // escribir falla con SQLITE_BUSY(_SNAPSHOT) sin esperar si el otro proceso (app o worker) escribió.
  return db.$client.transaction(fn).immediate();
}

/**
 * Corre `fn`, que solo lee, sobre una sola foto de la base. El worker es otro proceso y confirma cuando termina: sin
 * esto, cada consulta ve la base de su momento, y una pantalla armada con varias puede mezclar antes y después.
 * DEFERRED: no toma el lock de escritura; en WAL la foto queda fija desde la primera lectura hasta el final.
 */
export function readSnapshot<T>(db: Db, fn: () => T): T {
  return db.$client.transaction(fn).deferred();
}

const globalForDb = globalThis as typeof globalThis & { __miAmigoElFitDb?: Db };

/**
 * Base de la app. Ruta: DATABASE_PATH, o data/fit.db por defecto.
 * Vive en globalThis: el HMR de `next dev` reevalúa este módulo y, con una variable de módulo,
 * quedaría una conexión abierta por cada recarga.
 * El turbopackIgnore evita que el file tracing copie data/ (la base real) al build standalone.
 */
export function getDb(): Db {
  globalForDb.__miAmigoElFitDb ??= createDb(process.env.DATABASE_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "fit.db")).db;
  return globalForDb.__miAmigoElFitDb;
}
