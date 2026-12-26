import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { addDays, isIsoDate } from "@/lib/dates";

const BACKUP_FILE = /^fit-(\d{4})(\d{2})(\d{2})\.db$/;
/** Restos de una copia cortada a la mitad (SIGTERM, OOM, corte de luz): ahí el finally no llega a correr. */
const LEFTOVER_FILE = /^fit-\d{8}\.db\.tmp(-journal|-wal|-shm)?$/;

/** Nombre del backup de un día: 2026-11-10 → fit-20261110.db. */
export function backupFileName(date: string): string {
  return `fit-${date.replaceAll("-", "")}.db`;
}

export type BackupCheck = { foods: number; entries: number; lastEntryDate: string | null };
export type BackupResult = { file: string; check: BackupCheck };

/** Abre una copia en solo lectura, verifica su integridad y cuenta lo esencial. Tira error si algo falla. */
export function verifyBackup(file: string): BackupCheck {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = db.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new Error(`El backup ${file} no pasa integrity_check: ${String(integrity)}`);
    const foods = db.prepare("SELECT count(*) AS n FROM foods").get() as { n: number };
    const entries = db.prepare("SELECT count(*) AS n, max(date) AS last FROM diary_entries").get() as {
      n: number;
      last: string | null;
    };
    return { foods: foods.n, entries: entries.n, lastEntryDate: entries.last };
  } finally {
    db.close();
  }
}

/**
 * Copia en línea con la API de backup de SQLite: es consistente aunque la app esté escribiendo.
 * Copia todo en un solo paso: de a 100 páginas (el default), cada escritura de otro proceso reinicia
 * la copia, y con escrituras sostenidas no termina nunca. En WAL, un solo paso no bloquea a la app.
 * Escribe a un .tmp, lo pasa a journal DELETE (así no quedan -wal ni -shm al lado), lo verifica
 * y recién entonces lo renombra: un corte a mitad de camino nunca deja un backup roto con el nombre final.
 */
export async function backupDatabase(source: string, dir: string, date: string): Promise<BackupResult> {
  mkdirSync(dir, { recursive: true });
  for (const name of readdirSync(dir)) {
    if (LEFTOVER_FILE.test(name)) rmSync(path.join(dir, name), { force: true });
  }
  const file = path.join(dir, backupFileName(date));
  const tmp = `${file}.tmp`;
  try {
    const src = new Database(source, { readonly: true, fileMustExist: true });
    try {
      await src.backup(tmp, { progress: () => 0x7fffffff });
    } finally {
      src.close();
    }
    const copy = new Database(tmp);
    try {
      // La copia sale en WAL (la página 1 se copia tal cual). Si SQLite no puede cambiarla, devuelve el modo viejo sin error.
      const mode = copy.pragma("journal_mode = DELETE", { simple: true });
      if (mode !== "delete") throw new Error(`La copia quedó en journal_mode ${String(mode)}, no en delete`);
    } finally {
      copy.close();
    }
    const check = verifyBackup(tmp);
    renameSync(tmp, file);
    return { file, check };
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** Borra los backups con fecha anterior a los últimos `keepDays` días (incluido hoy). Devuelve los borrados. */
export function pruneBackups(dir: string, today: string, keepDays: number): string[] {
  if (!existsSync(dir)) return [];
  const oldestKept = addDays(today, -(keepDays - 1));
  const removed: string[] = [];
  for (const name of readdirSync(dir)) {
    const match = BACKUP_FILE.exec(name);
    if (!match) continue;
    if (`${match[1]}-${match[2]}-${match[3]}` < oldestKept) {
      rmSync(path.join(dir, name));
      removed.push(name);
    }
  }
  return removed.sort();
}

/**
 * Fecha (YYYY-MM-DD) del backup más reciente de `dir`, o null si la carpeta no existe o no tiene backups.
 * Cualquier otro error (permisos, un archivo en lugar de la carpeta) se relanza: no es lo mismo que "no hay".
 */
export function latestBackupDate(dir: string): string | null {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  let latest: string | null = null;
  for (const name of names) {
    const match = BACKUP_FILE.exec(name);
    if (!match) continue;
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    if (!isIsoDate(date)) continue;
    if (latest === null || date > latest) latest = date;
  }
  return latest;
}

/**
 * Carpeta de los backups: BACKUP_DIR o, si no está, backups/ al lado de la base (DATABASE_PATH o data/fit.db).
 * El turbopackIgnore evita que el file tracing copie data/ al build standalone, como en src/db/client.ts.
 */
export function defaultBackupDir(): string {
  const database = process.env.DATABASE_PATH || path.join(/* turbopackIgnore: true */ process.cwd(), "data", "fit.db");
  return process.env.BACKUP_DIR || path.join(path.dirname(database), "backups");
}
