import { verifyBackup } from "@/ops/backup";

const file = process.argv[2];
if (!file) {
  console.error("Uso: npm run backup:verify -- <archivo.db>");
  process.exit(1);
}

try {
  const check = verifyBackup(file);
  console.log(`OK: ${check.foods} alimentos, ${check.entries} entradas, última del ${check.lastEntryDate ?? "—"}`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
