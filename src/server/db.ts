import "server-only";
import { getDb, type Db } from "@/db/client";

/**
 * Base de la app para páginas, acciones y route handlers. Usarla siempre después de
 * `await requireUser()` o `await getUser()`: con Cache Components, una lectura síncrona de SQLite
 * que no espera antes una API de request se prerenderiza en el build y queda congelada.
 */
export function getAppDb(): Db {
  return getDb();
}
