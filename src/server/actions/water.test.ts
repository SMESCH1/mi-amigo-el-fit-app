import { beforeEach, describe, expect, it, vi } from "vitest";
import { addWaterAction, undoWaterAction } from "@/server/actions/water";
import { form, refreshMock, resetNextMocks } from "@/test/next-mocks";
import { addWater, listWater } from "@/water/service";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;

beforeEach(() => {
  resetNextMocks();
});

describe("addWaterAction", () => {
  it("suma el agua y refresca la pantalla", async () => {
    const db = resetNextMocks();
    expect(await addWaterAction(IDLE, form({ fecha: "2026-11-10", ml: "250" }))).toEqual({ ok: true });
    expect(listWater(db, "2026-11-10").map((w) => w.ml)).toEqual([250]);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("rechaza sin identidad, sin tocar la base", async () => {
    const db = resetNextMocks({ login: null });
    expect(await addWaterAction(IDLE, form({ fecha: "2026-11-10", ml: "250" }))).toEqual({ ok: false, error: "No autorizado" });
    expect(listWater(db, "2026-11-10")).toEqual([]);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("valida la cantidad", async () => {
    const result = await addWaterAction(IDLE, form({ fecha: "2026-11-10", ml: "0" }));
    expect(result).toMatchObject({ ok: false, error: "Entre 1 y 5000 ml" });
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

describe("undoWaterAction", () => {
  it("borra el registro pedido", async () => {
    const db = resetNextMocks();
    addWater(db, "2026-11-10", 250);
    const last = addWater(db, "2026-11-10", 500);
    expect(await undoWaterAction(IDLE, form({ id: String(last.id) }))).toEqual({ ok: true });
    expect(listWater(db, "2026-11-10").map((w) => w.ml)).toEqual([250]);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("avisa si el registro ya no existe, sin refrescar", async () => {
    const db = resetNextMocks();
    addWater(db, "2026-11-10", 250);
    expect(await undoWaterAction(IDLE, form({ id: "999" }))).toEqual({ ok: false, error: "Ese registro de agua ya no existe." });
    expect(listWater(db, "2026-11-10")).toHaveLength(1);
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
