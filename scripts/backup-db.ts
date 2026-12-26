import "./load-env";
import path from "node:path";
import { todayAR } from "@/lib/dates";
import { backupDatabase, defaultBackupDir, pruneBackups } from "@/ops/backup";

/** Días que se conservan en el servidor (spec, sección 10). El VPS poda por su cuenta. */
const KEEP_DAYS = 14;

async function main() {
  // Los backups tienen datos de salud: solo los lee su dueño (UID 1000, el mismo en el contenedor y en el host).
  process.umask(0o077);
  const source = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "fit.db");
  const dir = defaultBackupDir();
  const today = todayAR();
  const { file, check } = await backupDatabase(source, dir, today);
  const removed = pruneBackups(dir, today, KEEP_DAYS);
  console.log(
    `Backup: ${file} (${check.foods} alimentos, ${check.entries} entradas, última del ${check.lastEntryDate ?? "—"})`,
  );
  if (removed.length > 0) console.log(`Borrados por antigüedad: ${removed.join(", ")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
