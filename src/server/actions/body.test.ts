import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { latestWeight, listMeasurements, listWeights, logMeasurement, logWeight } from "@/body/service";
import { deleteMeasurementAction, deleteWeightAction, logMeasurementAction, logWeightAction } from "@/server/actions/body";
import { form, refreshMock, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;
const TODAY = "2026-11-10";
const FUTURE = "La fecha no puede ser posterior a hoy";

beforeEach(() => {
  resetNextMocks();
  // 12:00 en Buenos Aires: todayAR() da 2026-11-10.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-10T15:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("logWeightAction", () => {
  it("registra el peso con coma decimal y refresca", async () => {
    const db = resetNextMocks();
    expect(await logWeightAction(IDLE, form({ fecha: TODAY, kg: "82,5" }))).toEqual({ ok: true });
    expect(latestWeight(db, TODAY)).toMatchObject({ date: TODAY, kg: 82.5 });
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("un día que ya tenía peso queda con el nuevo", async () => {
    const db = resetNextMocks();
    logWeight(db, "2026-11-09", 83);
    await logWeightAction(IDLE, form({ fecha: "2026-11-09", kg: "82,8" }));
    expect(listWeights(db, "2026-11-09", "2026-11-09").map((w) => w.kg)).toEqual([82.8]);
  });

  it("rechaza una fecha posterior a hoy", async () => {
    const db = resetNextMocks();
    expect(await logWeightAction(IDLE, form({ fecha: "2026-11-11", kg: "80" }))).toEqual({
      ok: false,
      error: FUTURE,
      fieldErrors: { fecha: FUTURE },
    });
    expect(latestWeight(db, "2026-11-30")).toBeUndefined();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("hoy es el día de Argentina, no el de UTC", async () => {
    const db = resetNextMocks();
    // 02:00 del 11 en UTC son las 23:00 del 10 en Buenos Aires.
    vi.setSystemTime(new Date("2026-11-11T02:00:00Z"));
    expect(await logWeightAction(IDLE, form({ fecha: "2026-11-11", kg: "80" }))).toMatchObject({ ok: false, error: FUTURE });
    expect(await logWeightAction(IDLE, form({ fecha: "2026-11-10", kg: "80" }))).toEqual({ ok: true });
    expect(latestWeight(db, "2026-11-30")).toMatchObject({ date: "2026-11-10", kg: 80 });
  });

  it("valida el rango", async () => {
    expect(await logWeightAction(IDLE, form({ fecha: TODAY, kg: "15" }))).toMatchObject({
      ok: false,
      error: "El peso tiene que estar entre 20 y 400 kg",
    });
  });
});

describe("deleteWeightAction", () => {
  it("borra el peso de ese día y refresca", async () => {
    const db = resetNextMocks();
    logWeight(db, "2026-11-09", 83);
    expect(await deleteWeightAction(IDLE, form({ fecha: "2026-11-09" }))).toEqual({ ok: true });
    expect(latestWeight(db, TODAY)).toBeUndefined();
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("avisa si ya no estaba", async () => {
    expect(await deleteWeightAction(IDLE, form({ fecha: "2026-11-09" }))).toEqual({ ok: false, error: "Ese peso ya no existe" });
  });
});

describe("logMeasurementAction", () => {
  it("registra la medida con coma decimal y refresca", async () => {
    const db = resetNextMocks();
    expect(await logMeasurementAction(IDLE, form({ fecha: TODAY, type: "cintura", value: "90,5" }))).toEqual({ ok: true });
    expect(listMeasurements(db, "cintura", TODAY, TODAY).map((m) => m.value)).toEqual([90.5]);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("muestra el error del servicio para un porcentaje imposible", async () => {
    expect(await logMeasurementAction(IDLE, form({ fecha: TODAY, type: "grasa_pct", value: "120" }))).toEqual({
      ok: false,
      error: "El porcentaje de grasa tiene que estar entre 0 y 100",
    });
  });

  it("rechaza un tipo que no existe y una fecha futura", async () => {
    expect(await logMeasurementAction(IDLE, form({ fecha: TODAY, type: "brazo", value: "30" }))).toMatchObject({
      ok: false,
      error: "Elegí la medida",
    });
    expect(await logMeasurementAction(IDLE, form({ fecha: "2026-11-12", type: "cintura", value: "90" }))).toMatchObject({
      ok: false,
      error: FUTURE,
    });
  });
});

describe("deleteMeasurementAction", () => {
  it("borra por id y refresca", async () => {
    const db = resetNextMocks();
    const cuello = logMeasurement(db, { date: TODAY, type: "cuello", value: 38 });
    expect(await deleteMeasurementAction(IDLE, form({ id: String(cuello.id) }))).toEqual({ ok: true });
    expect(listMeasurements(db, "cuello", TODAY, TODAY)).toEqual([]);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("avisa si ya no estaba", async () => {
    expect(await deleteMeasurementAction(IDLE, form({ id: "999" }))).toEqual({ ok: false, error: "Esa medida ya no existe" });
  });
});
