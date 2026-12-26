import * as XLSX from "xlsx";
import { inTransaction, type Db } from "@/db/client";
import { upsertBySourceRef } from "@/foods/repo";
import { ARGENFOODS_GROUPS, parseArgenfoodsRows, type ArgenfoodsGroup, type SkippedRow } from "./parse";

export const ARGENFOODS_BASE_URL = "https://www.argenfood.unlu.edu.ar/Tablas/Grupo/";

export const ARGENFOODS_USER_AGENT = "mi-amigo-el-fit/0.1 (uso personal, no comercial)";

const OLE2_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

export type ImportSummary = {
  created: number;
  updated: number;
  imputed: number;
  kcalComputed: number;
  zeroed: number;
  skipped: (SkippedRow & { group: ArgenfoodsGroup })[];
};

export function rowsFromWorkbook(data: ArrayBuffer): unknown[][] {
  const wb = XLSX.read(new Uint8Array(data), { type: "array" });
  const first = wb.SheetNames[0];
  if (!first) throw new Error("La planilla no tiene hojas");
  return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[first], {
    header: 1,
    raw: true,
    defval: null,
    blankrows: true,
  });
}

/**
 * Baja las planillas de ARGENFOODS y las carga como alimentos `argenfoods`.
 * Licencia: uso personal y no comercial (ADR-0004). Las planillas no se guardan ni se commitean.
 */
export async function importArgenfoods(
  db: Db,
  fetchFn: FetchLike = fetch,
  groups: readonly ArgenfoodsGroup[] = ARGENFOODS_GROUPS,
): Promise<ImportSummary> {
  const summary: ImportSummary = { created: 0, updated: 0, imputed: 0, kcalComputed: 0, zeroed: 0, skipped: [] };
  const downloaded: { group: ArgenfoodsGroup; parsed: ReturnType<typeof parseArgenfoodsRows> }[] = [];

  // Fase 1: bajar y parsear todo. Cualquier error corta antes de escribir.
  for (const group of groups) {
    const url = `${ARGENFOODS_BASE_URL}${group}.xls`;
    const res = await fetchFn(url, {
      headers: { "User-Agent": ARGENFOODS_USER_AGENT },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`ARGENFOODS ${group}: HTTP ${res.status} en ${url}`);
    const data = await res.arrayBuffer();
    const head = new Uint8Array(data, 0, Math.min(8, data.byteLength));
    if (head.length < 8 || !OLE2_SIGNATURE.every((b, i) => head[i] === b)) {
      throw new Error(`ARGENFOODS ${group}: la respuesta de ${url} no es una planilla .xls`);
    }
    const parsed = parseArgenfoodsRows(rowsFromWorkbook(data), group);
    if (parsed.foods.length === 0) throw new Error(`ARGENFOODS ${group}: la planilla no tiene alimentos`);
    downloaded.push({ group, parsed });
  }

  // Fase 2: una sola transacción: entra todo o no entra nada.
  inTransaction(db, () => {
    for (const { group, parsed } of downloaded) {
      for (const food of parsed.foods) {
        const { created } = upsertBySourceRef(db, {
          source: "argenfoods",
          sourceRef: food.sourceRef,
          name: food.name,
          kcal: food.kcal,
          proteinG: food.proteinG,
          carbsG: food.carbsG,
          fatG: food.fatG,
          fiberG: food.fiberG,
          sodiumMg: food.sodiumMg,
          kcalComputed: food.kcalComputed,
        });
        if (created) summary.created += 1;
        else summary.updated += 1;
        if (food.imputed.length > 0) summary.imputed += 1;
        if (food.kcalComputed) summary.kcalComputed += 1;
        if (food.zeroed.length > 0) summary.zeroed += 1;
      }
      summary.skipped.push(...parsed.skipped.map((s) => ({ ...s, group })));
    }
  });

  return summary;
}
