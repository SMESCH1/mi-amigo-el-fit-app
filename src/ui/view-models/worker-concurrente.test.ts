import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDb, inTransaction } from "@/db/client";
import * as entries from "@/diary/entries";
import { claimNextJob, completeJob, createParseJob } from "@/llm/jobs";
import { createWeeklySummaryJob } from "@/llm/weekly-summary";
import * as weekly from "@/summary/weekly-stats";
import { makeBodyProfile, makeFood, makeTdeeHistory, WEEK_STATS } from "@/test/factories";
import { getHoyView } from "@/ui/view-models/hoy";
import { getProgresoView } from "@/ui/view-models/progreso";

/**
 * El worker es otro proceso y confirma su transacción cuando termina, aunque la app esté a mitad de armar una pantalla.
 * Acá confirma justo después de la primera lectura de la pantalla (con un espía): la pantalla tiene que salir entera de
 * antes o entera de después. Si sale mezclada, el refresco automático se apaga y queda así hasta navegar (E2E del
 * 2026-11-13: los totales de Hoy ya sumaban la banana y la cena seguía vacía, sin "procesando…").
 */
vi.mock("@/diary/entries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/diary/entries")>();
  return { ...actual, listDay: vi.fn(actual.listDay) };
});
vi.mock("@/summary/weekly-stats", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/summary/weekly-stats")>();
  return { ...actual, latestWeeklySummary: vi.fn(actual.latestWeeklySummary) };
});

const DAY = "2026-03-10";

/** La app y el worker, cada uno con su conexión a la misma base en disco (en memoria no se comparte). */
function twoConnections() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fit-worker-concurrente-"));
  const file = path.join(dir, "fit.db");
  const app = createDb(file);
  const worker = createDb(file, { runMigrations: false });
  return {
    app: app.db,
    worker: worker.db,
    close: () => {
      worker.sqlite.close();
      app.sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

let close: (() => void) | undefined;
afterEach(() => {
  close?.();
  close = undefined;
});

describe("las pantallas que se refrescan solas leen una sola foto de la base", () => {
  it("Hoy: si el worker carga el texto a mitad de la lectura, la pantalla es la de antes y se sigue refrescando", async () => {
    const real = await vi.importActual<typeof import("@/diary/entries")>("@/diary/entries");
    const db = twoConnections();
    close = db.close;
    const banana = makeFood(db.app, { name: "Banana", kcal: 90, proteinG: 1, carbsG: 22, fatG: 0.3 });
    createParseJob(db.app, { text: "2 bananas", date: DAY, meal: "cena" });
    const lease = claimNextJob(db.worker)!;
    vi.mocked(entries.listDay).mockImplementationOnce((appDb, date) => {
      const rows = real.listDay(appDb, date);
      // Lo que hace processParseJob al final: las entradas y el job done, en una transacción.
      inTransaction(db.worker, () => {
        real.addEntry(db.worker, { date: DAY, meal: "cena", foodId: banana.id, grams: 100, status: "sin_revisar", llmJobId: lease.id });
        completeJob(db.worker, lease, { entries: 1, newFoods: 0 });
      });
      return rows;
    });

    const during = getHoyView(db.app, DAY);
    const cena = during.meals.find((m) => m.meal === "cena")!;
    expect(cena.entries).toEqual([]);
    expect(cena.jobs).toHaveLength(1);
    expect(during.totals.kcal).toBe(0);
    expect(during.hasOpenJobs).toBe(true);

    // El refresco siguiente ya ve lo del worker.
    const after = getHoyView(db.app, DAY);
    expect(after.meals.find((m) => m.meal === "cena")).toMatchObject({ kcal: 90, entries: [{ name: "Banana" }], jobs: [] });
    expect(after.totals.kcal).toBe(90);
    expect(after.hasOpenJobs).toBe(false);
  });

  it("Progreso: si el worker guarda el resumen a mitad de la lectura, la pantalla es la de antes y se sigue refrescando", async () => {
    const real = await vi.importActual<typeof import("@/summary/weekly-stats")>("@/summary/weekly-stats");
    const db = twoConnections();
    close = db.close;
    createWeeklySummaryJob(db.app, WEEK_STATS.weekStart);
    const lease = claimNextJob(db.worker)!;
    vi.mocked(weekly.latestWeeklySummary).mockImplementationOnce((appDb) => {
      const summary = real.latestWeeklySummary(appDb);
      // Lo que hace processWeeklySummaryJob al final: el resumen y el job done, en una transacción.
      inTransaction(db.worker, () => {
        real.saveWeeklySummary(db.worker, { stats: WEEK_STATS, text: null });
        completeJob(db.worker, lease, { weekStart: WEEK_STATS.weekStart, daysLogged: WEEK_STATS.daysLogged, withText: false });
      });
      return summary;
    });

    const today = "2026-11-10";
    expect(getProgresoView(db.app, today, 30)).toMatchObject({
      weekly: null,
      weeklyPending: { weekStart: WEEK_STATS.weekStart },
      hasOpenJobs: true,
    });
    expect(getProgresoView(db.app, today, 30)).toMatchObject({
      weekly: { text: null },
      weeklyPending: null,
      hasOpenJobs: false,
    });
  });

  it("Progreso: el gasto estimado sale de la misma foto que el resto (H33)", async () => {
    const real = await vi.importActual<typeof import("@/summary/weekly-stats")>("@/summary/weekly-stats");
    const db = twoConnections();
    close = db.close;
    const today = "2026-11-10";
    makeBodyProfile(db.app, { today });
    makeTdeeHistory(db.app, { today, kcal: 2400 });
    const medialuna = makeFood(db.app, { name: "Medialuna" }); // 100 kcal cada 100 g
    vi.mocked(weekly.latestWeeklySummary).mockImplementationOnce((appDb) => {
      const summary = real.latestWeeklySummary(appDb);
      // El worker confirma una comida de ayer (lo que hace processParseJob): 2.800 kcal más suben el promedio 100.
      entries.addEntry(db.worker, { date: "2026-11-09", meal: "cena", foodId: medialuna.id, grams: 2800 });
      return summary;
    });

    expect(getProgresoView(db.app, today, 30).gasto).toMatchObject({ status: "ok", tdee: 2400 });
    expect(getProgresoView(db.app, today, 30).gasto).toMatchObject({ status: "ok", tdee: 2500 });
  });
});
