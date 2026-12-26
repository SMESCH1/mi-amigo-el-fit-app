import { describe, expect, it } from "vitest";
import { testDb } from "@/test/db";
import { addWater, deleteWater, listWater, waterTotal } from "@/water/service";

describe("agua", () => {
  it("suma lo del día y permite borrar", () => {
    const db = testDb();
    addWater(db, "2026-11-10", 250);
    const big = addWater(db, "2026-11-10", 500);
    addWater(db, "2026-11-11", 250);
    expect(waterTotal(db, "2026-11-10")).toBe(750);
    deleteWater(db, big.id);
    expect(listWater(db, "2026-11-10").map((e) => e.ml)).toEqual([250]);
  });

  it("deleteWater devuelve si borró algo", () => {
    const db = testDb();
    const w = addWater(db, "2026-11-10", 250);
    expect(deleteWater(db, w.id)).toBe(true);
    expect(deleteWater(db, w.id)).toBe(false);
  });

  it("valida la cantidad y la fecha", () => {
    const db = testDb();
    expect(() => addWater(db, "2026-11-10", 0)).toThrow("La cantidad de agua tiene que estar entre 1 y 5000 ml");
    expect(() => addWater(db, "2026-11-10", 250.5)).toThrow("La cantidad de agua tiene que estar entre 1 y 5000 ml");
    expect(() => addWater(db, "hoy", 250)).toThrow("Fecha inválida");
  });

  it("acepta 5000 ml y rechaza 5001", () => {
    const db = testDb();
    expect(addWater(db, "2026-11-10", 5000).ml).toBe(5000);
    expect(() => addWater(db, "2026-11-10", 5001)).toThrow("La cantidad de agua tiene que estar entre 1 y 5000 ml");
  });

  it("valida la fecha al listar", () => {
    expect(() => listWater(testDb(), "hoy")).toThrow("Fecha inválida");
  });
});
