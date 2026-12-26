import "server-only";
import type { Db } from "@/db/client";
import { mapOffProduct, type OffPrefill } from "@/foods/off";
import { getCachedOff } from "@/foods/off-cache";

/** Lo que Open Food Facts sabe de un código (ya consultado por resolveBarcodeAction), para prellenar el alta. */
export function getBarcodePrefill(db: Db, barcode: string): OffPrefill | null {
  const cached = getCachedOff(db, barcode);
  return cached?.found ? mapOffProduct(cached.raw, barcode).prefill : null;
}
