import { sql } from "drizzle-orm";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { ARGENFOODS_BASE_URL, ARGENFOODS_USER_AGENT, importArgenfoods, rowsFromWorkbook, type FetchLike } from "@/foods/argenfoods/import";
import { LECHE_ROWS, lecheSheet } from "@/foods/argenfoods/test-fixtures";
import { searchFoods } from "@/foods/search";
import { testDb } from "@/test/db";

function workbook(rows: unknown[][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Hoja1");
  return XLSX.write(wb, { type: "array", bookType: "biff8" }) as ArrayBuffer;
}

function fakeFetch(rows: unknown[][], calls: string[] = []): FetchLike {
  const data = workbook(rows);
  return async (url) => {
    calls.push(url);
    return { ok: true, status: 200, arrayBuffer: async () => data };
  };
}

describe("rowsFromWorkbook", () => {
  it("devuelve las filas de la primera hoja, con null en las celdas vacías", () => {
    const rows = rowsFromWorkbook(workbook([["a", null, 1]]));
    expect(rows[0]).toEqual(["a", null, 1]);
  });
});

describe("importArgenfoods", () => {
  it("baja la planilla del grupo, importa y resume", async () => {
    const db = testDb();
    const calls: string[] = [];
    const summary = await importArgenfoods(db, fakeFetch(LECHE_ROWS, calls), ["Leche"]);
    expect(calls).toEqual([`${ARGENFOODS_BASE_URL}Leche.xls`]);
    expect(summary).toEqual({
      created: 6,
      updated: 0,
      imputed: 3,
      kcalComputed: 1,
      zeroed: 1,
      skipped: [{ group: "Leche", sourceRef: "Leche-103", name: "Carne con solo grasa", reason: "sin kcal ni proteína" }],
    });
    expect(searchFoods(db, "avena")[0]).toMatchObject({
      name: "Avena (Avena sativa)",
      source: "argenfoods",
      sourceRef: "Leche-106",
      carbsG: 66.5,
      verified: true,
    });
  });

  it("es idempotente: la segunda corrida actualiza sin duplicar", async () => {
    const db = testDb();
    await importArgenfoods(db, fakeFetch(LECHE_ROWS), ["Leche"]);
    const again = await importArgenfoods(db, fakeFetch(LECHE_ROWS), ["Leche"]);
    expect(again).toMatchObject({ created: 0, updated: 6 });
    expect(db.get<{ n: number }>(sql`SELECT count(*) AS n FROM foods`)?.n).toBe(6);
  });

  it("falla ruidosamente si la descarga no responde 200", async () => {
    const db = testDb();
    const failing: FetchLike = async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) });
    await expect(importArgenfoods(db, failing, ["Leche"])).rejects.toThrow(/ARGENFOODS Leche: HTTP 404/);
  });

  it("no escribe nada si falla un grupo a mitad de camino", async () => {
    const db = testDb();
    const data = workbook(LECHE_ROWS);
    let calls = 0;
    const flaky: FetchLike = async () => {
      calls += 1;
      return calls === 1
        ? { ok: true, status: 200, arrayBuffer: async () => data }
        : { ok: false, status: 500, arrayBuffer: async () => new ArrayBuffer(0) };
    };
    await expect(importArgenfoods(db, flaky, ["Leche", "Carnes"])).rejects.toThrow(/ARGENFOODS Carnes: HTTP 500/);
    expect(db.get<{ n: number }>(sql`SELECT count(*) AS n FROM foods`)?.n).toBe(0);
  });

  it("rechaza una respuesta que no es una planilla .xls", async () => {
    const db = testDb();
    const html = new TextEncoder().encode("<html><body>Error</body></html>").buffer as ArrayBuffer;
    const fetchHtml: FetchLike = async () => ({ ok: true, status: 200, arrayBuffer: async () => html });
    await expect(importArgenfoods(db, fetchHtml, ["Leche"])).rejects.toThrow(
      /ARGENFOODS Leche: la respuesta de .* no es una planilla \.xls/,
    );
  });

  it("rechaza una planilla sin alimentos", async () => {
    const db = testDb();
    await expect(importArgenfoods(db, fakeFetch(lecheSheet()), ["Leche"])).rejects.toThrow(
      "ARGENFOODS Leche: la planilla no tiene alimentos",
    );
  });

  it("se identifica con un User-Agent genérico y usa timeout", async () => {
    const db = testDb();
    const inits: Parameters<FetchLike>[1][] = [];
    const data = workbook(LECHE_ROWS);
    const spy: FetchLike = async (_url, init) => {
      inits.push(init);
      return { ok: true, status: 200, arrayBuffer: async () => data };
    };
    await importArgenfoods(db, spy, ["Leche"]);
    expect(inits[0]?.headers?.["User-Agent"]).toBe(ARGENFOODS_USER_AGENT);
    expect(inits[0]?.signal).toBeInstanceOf(AbortSignal);
  });
});
