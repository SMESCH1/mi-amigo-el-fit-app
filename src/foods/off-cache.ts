import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { offCache } from "@/db/schema";
import { mapOffProduct, type OffLookup } from "@/foods/off";

/** Un "no encontrado" o un producto incompleto se vuelve a preguntar después de esto: OFF suma productos todo el tiempo. */
const NOT_FOUND_TTL_DAYS = 30;

/**
 * Lo que dijo OFF de este código, o undefined si hay que volver a preguntar: nunca se preguntó, el
 * "no encontrado" o el producto incompleto venció, o la fila está corrupta.
 */
export function getCachedOff(db: Db, barcode: string, now: Date = new Date()): OffLookup | undefined {
  const row = db.select().from(offCache).where(eq(offCache.barcode, barcode)).get();
  if (!row) return undefined;
  let lookup: OffLookup;
  if (row.found) {
    try {
      lookup = { found: true, raw: JSON.parse(row.rawJson ?? "null") as unknown };
    } catch {
      return undefined; // fila corrupta: equivale a no tener cache y se vuelve a consultar
    }
    // Un producto incompleto también vence: alguien puede completarlo en OFF.
    if (mapOffProduct(lookup.raw, barcode).food) return lookup;
  } else {
    lookup = { found: false };
  }
  const ageDays = (now.getTime() - Date.parse(row.fetchedAt)) / 86_400_000;
  return ageDays < NOT_FOUND_TTL_DAYS ? lookup : undefined;
}

export function putCachedOff(db: Db, barcode: string, lookup: OffLookup, now: Date = new Date()): void {
  const values = {
    rawJson: lookup.found ? JSON.stringify(lookup.raw) : null,
    found: lookup.found,
    fetchedAt: now.toISOString(),
  };
  db.insert(offCache)
    .values({ barcode, ...values })
    .onConflictDoUpdate({ target: offCache.barcode, set: values })
    .run();
}
