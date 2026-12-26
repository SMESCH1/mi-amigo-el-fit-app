import { describe, expect, it } from "vitest";
import {
  deleteMeasurement, deleteWeight, latestMeasurement, latestWeight, listMeasurements, listRecentMeasurements,
  listRecentWeights, listWeights, logMeasurement, logWeight, movingAverage7,
} from "@/body/service";
import type { MeasurementType } from "@/db/schema";
import { testDb } from "@/test/db";

describe("peso", () => {
  it("guarda un valor por día y el último registrado reemplaza al anterior", () => {
    const db = testDb();
    logWeight(db, "2026-11-01", 80.4);
    logWeight(db, "2026-11-01", 80.1);
    logWeight(db, "2026-11-05", 79.8);
    expect(listWeights(db, "2026-11-01", "2026-11-30").map((w) => [w.date, w.kg])).toEqual([
      ["2026-11-01", 80.1],
      ["2026-11-05", 79.8],
    ]);
    expect(latestWeight(db, "2026-11-04")?.kg).toBe(80.1);
    expect(latestWeight(db, "2026-10-01")).toBeUndefined();
    deleteWeight(db, "2026-11-05");
    expect(latestWeight(db, "2026-11-30")?.kg).toBe(80.1);
  });

  it("valida el peso", () => {
    const db = testDb();
    expect(() => logWeight(db, "2026-11-01", 5)).toThrow("El peso tiene que estar entre 20 y 400 kg");
    expect(() => logWeight(db, "hoy", 80)).toThrow("Fecha inválida");
    expect(() => listWeights(db, "hoy", "2026-11-30")).toThrow("Fecha inválida");
  });
});

describe("movingAverage7", () => {
  it("promedia los pesos de los últimos 7 días calendario de cada punto", () => {
    expect(
      movingAverage7([
        { date: "2026-11-08", kg: 78 },
        { date: "2026-11-01", kg: 80 },
        { date: "2026-11-03", kg: 79 },
      ]),
    ).toEqual([
      { date: "2026-11-01", kg: 80, avg7: 80 },
      { date: "2026-11-03", kg: 79, avg7: 79.5 },
      { date: "2026-11-08", kg: 78, avg7: 78.5 },
    ]);
  });
});

describe("movingAverage7 (borde)", () => {
  it("incluye un punto exactamente 6 días antes", () => {
    const r = movingAverage7([
      { date: "2026-11-01", kg: 80 },
      { date: "2026-11-07", kg: 78 },
    ]);
    expect(r[1].avg7).toBe(79);
  });
});

describe("medidas", () => {
  it("guarda una medida por tipo y día", () => {
    const db = testDb();
    logMeasurement(db, { date: "2026-11-01", type: "cintura", value: 90 });
    logMeasurement(db, { date: "2026-11-01", type: "cintura", value: 89.5 });
    logMeasurement(db, { date: "2026-11-01", type: "cadera", value: 100 });
    expect(listMeasurements(db, "cintura", "2026-11-01", "2026-11-30").map((m) => m.value)).toEqual([89.5]);
  });

  it("rechaza un tipo de medida inexistente", () => {
    const db = testDb();
    expect(() => logMeasurement(db, { date: "2026-11-01", type: "brazo" as MeasurementType, value: 30 })).toThrow(
      "Tipo de medida inválido: brazo",
    );
  });

  it("valida el porcentaje de grasa y los valores positivos", () => {
    const db = testDb();
    expect(() => logMeasurement(db, { date: "2026-11-01", type: "grasa_pct", value: 120 })).toThrow(
      "El porcentaje de grasa tiene que estar entre 0 y 100",
    );
    expect(() => logMeasurement(db, { date: "2026-11-01", type: "cintura", value: 0 })).toThrow(
      "La medida tiene que ser mayor que cero",
    );
  });
});

describe("listados recientes y borrados", () => {
  it("deleteWeight avisa si había un peso ese día", () => {
    const db = testDb();
    logWeight(db, "2026-11-01", 80);
    expect(deleteWeight(db, "2026-11-01")).toBe(true);
    expect(deleteWeight(db, "2026-11-01")).toBe(false);
  });

  it("listRecentWeights trae los más nuevos primero", () => {
    const db = testDb();
    logWeight(db, "2026-11-01", 83);
    logWeight(db, "2026-11-03", 82.5);
    logWeight(db, "2026-11-02", 82.8);
    expect(listRecentWeights(db, 2).map((w) => [w.date, w.kg])).toEqual([
      ["2026-11-03", 82.5],
      ["2026-11-02", 82.8],
    ]);
  });

  it("latestMeasurement devuelve la última de ese tipo hasta la fecha", () => {
    const db = testDb();
    logMeasurement(db, { date: "2026-11-01", type: "cintura", value: 92 });
    logMeasurement(db, { date: "2026-11-05", type: "cintura", value: 90 });
    logMeasurement(db, { date: "2026-11-06", type: "cadera", value: 100 });
    expect(latestMeasurement(db, "cintura", "2026-11-04")?.value).toBe(92);
    // La fecha de corte cuenta: la vista lo llama con hoy.
    expect(latestMeasurement(db, "cintura", "2026-11-05")?.value).toBe(90);
    expect(latestMeasurement(db, "cintura", "2026-11-30")?.value).toBe(90);
    expect(latestMeasurement(db, "cuello", "2026-11-30")).toBeUndefined();
  });

  it("listRecentMeasurements ordena de la más nueva a la más vieja", () => {
    const db = testDb();
    logMeasurement(db, { date: "2026-11-01", type: "cintura", value: 92 });
    logMeasurement(db, { date: "2026-11-05", type: "cadera", value: 100 });
    logMeasurement(db, { date: "2026-11-05", type: "cintura", value: 90 });
    expect(listRecentMeasurements(db, 10).map((m) => [m.date, m.type])).toEqual([
      ["2026-11-05", "cintura"],
      ["2026-11-05", "cadera"],
      ["2026-11-01", "cintura"],
    ]);
  });

  it("deleteMeasurement borra por id y avisa si no existía", () => {
    const db = testDb();
    const m = logMeasurement(db, { date: "2026-11-01", type: "cuello", value: 38 });
    expect(deleteMeasurement(db, m.id)).toBe(true);
    expect(deleteMeasurement(db, m.id)).toBe(false);
    expect(latestMeasurement(db, "cuello", "2026-11-30")).toBeUndefined();
  });
});
