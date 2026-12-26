import { getAppDb } from "./server/db";

/**
 * Abre la base y aplica las migraciones. Vive en un módulo aparte, solo de Node, para que
 * `instrumentation.ts` no arrastre `process.exit` al bundle del runtime edge.
 * Si no puede abrir o migrar, el proceso termina: falla ruidosamente para que Docker no lo dé por sano.
 */
export function migrateOnBoot(): void {
  try {
    getAppDb();
  } catch (err) {
    console.error("[instrumentation] no se pudo abrir o migrar la base", err);
    process.exit(1);
  }
}
