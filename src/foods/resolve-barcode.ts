import type { Db } from "@/db/client";
import { isRestrictedBarcode } from "@/foods/barcode";
import { fetchOffProduct, mapOffProduct, type OffLookup, type OffPrefill } from "@/foods/off";
import { getCachedOff, putCachedOff } from "@/foods/off-cache";
import { findBySourceRef, upsertBySourceRef } from "@/foods/repo";

export type BarcodeResolution =
  | { kind: "food"; foodId: number }
  /** Al alta de alimento propio: con lo que haya de OFF (prefill) o nada; offline si OFF no respondió. */
  | { kind: "new"; barcode: string; prefill: OffPrefill | null; offline: boolean };

/**
 * Spec 6.4: alimentos propios con ese código, alimentos de OFF ya creados, la cache y, por último, la API.
 * `barcode` ya viene normalizado (normalizeBarcode).
 */
export async function resolveBarcode(
  db: Db,
  barcode: string,
  deps: { fetchProduct?: (barcode: string) => Promise<OffLookup>; now?: Date } = {},
): Promise<BarcodeResolution> {
  const known = findBySourceRef(db, "custom", barcode) ?? findBySourceRef(db, "off", barcode);
  if (known) return { kind: "food", foodId: known.id };

  // Una etiqueta de balanza no es un producto de OFF: ni se consulta ni se guarda en la cache.
  if (isRestrictedBarcode(barcode)) return { kind: "new", barcode, prefill: null, offline: false };

  let lookup = getCachedOff(db, barcode, deps.now);
  if (!lookup) {
    try {
      lookup = await (deps.fetchProduct ?? fetchOffProduct)(barcode);
    } catch (err) {
      console.error("[off] no se pudo consultar Open Food Facts", err);
      return { kind: "new", barcode, prefill: null, offline: true };
    }
    putCachedOff(db, barcode, lookup, deps.now);
  }
  if (!lookup.found) return { kind: "new", barcode, prefill: null, offline: false };

  const { food, prefill } = mapOffProduct(lookup.raw, barcode);
  if (!food) return { kind: "new", barcode, prefill, offline: false };
  return { kind: "food", foodId: upsertBySourceRef(db, food).food.id };
}
