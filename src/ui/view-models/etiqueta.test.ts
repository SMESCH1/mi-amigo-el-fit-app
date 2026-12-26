import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { claimNextJob, completeJob, createParseJob, failJob } from "@/llm/jobs";
import { createLabelJob } from "@/llm/label-job";
import { testDb } from "@/test/db";
import { fakeJpeg } from "@/test/factories";
import { getLabelView, mergePrefill } from "@/ui/view-models/etiqueta";

const T0 = new Date("2026-11-12T15:00:00.000Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const CONTEXT = { codigo: "7790000000010", fecha: "2026-11-12", comida: "merienda" } as const;
const VALUES = { name: "Barrita de prueba", brand: "Marca Foto", servingG: 25, kcal: 452, proteinG: 6, carbsG: 60, fatG: 20 };

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function label(db: ReturnType<typeof testDb>) {
  const root = mkdtempSync(path.join(os.tmpdir(), "fit-vm-etiqueta-"));
  roots.push(root);
  return createLabelJob(db, path.join(root, "etiquetas"), { image: fakeJpeg(), context: CONTEXT, now: T0 });
}

describe("getLabelView", () => {
  it("mientras espera o la leen, 'leyendo'; a los 5 minutos, 'todavía no'", () => {
    const db = testDb();
    const job = label(db);
    expect(getLabelView(db, job.id, at(1))).toEqual({ id: job.id, status: "reading", context: CONTEXT, prefill: null });
    claimNextJob(db, at(1));
    expect(getLabelView(db, job.id, at(4))?.status).toBe("reading");
    expect(getLabelView(db, job.id, at(6))?.status).toBe("waiting");
  });

  it("leída: los valores por 100 g y la porción, con los nombres del formulario", () => {
    const db = testDb();
    const job = label(db);
    completeJob(db, claimNextJob(db, T0)!, VALUES, at(1));
    expect(getLabelView(db, job.id, at(2))).toEqual({
      id: job.id,
      status: "done",
      context: CONTEXT,
      prefill: { name: "Barrita de prueba", brand: "Marca Foto", kcal: 452, proteinG: 6, carbsG: 60, fatG: 20, defaultServingG: 25 },
    });
  });

  it("fallada, o leída con un resultado que no cumple: no se pudo leer", () => {
    const db = testDb();
    const failed = label(db);
    failJob(db, failed.id, "no se pudo leer");
    expect(getLabelView(db, failed.id)?.status).toBe("failed");
    const broken = label(db);
    completeJob(db, claimNextJob(db, T0)!, { ...VALUES, kcal: 5000 }, at(1));
    expect(getLabelView(db, broken.id)).toMatchObject({ status: "failed", prefill: null });
  });

  it("un id que no es de una etiqueta, o que no existe, es null", () => {
    const db = testDb();
    const text = createParseJob(db, { text: "pan", date: "2026-11-12", meal: "cena" });
    expect(getLabelView(db, text.id)).toBeNull();
    expect(getLabelView(db, 999)).toBeNull();
  });
});

describe("mergePrefill", () => {
  const OFF = { name: "Barrita OFF", brand: "Marca OFF", kcal: null, proteinG: 7, carbsG: null, fatG: null };
  const READ = { name: null, brand: null, kcal: 452, proteinG: 6, carbsG: 60, fatG: 20, defaultServingG: 25 };

  it("lo leído en la foto manda; lo que no se vio sale de Open Food Facts", () => {
    expect(mergePrefill(OFF, READ)).toEqual({ name: "Barrita OFF", brand: "Marca OFF", kcal: 452, proteinG: 6, carbsG: 60, fatG: 20, defaultServingG: 25 });
    expect(mergePrefill(null, READ)).toEqual(READ);
  });

  it("sin lectura, lo de Open Food Facts sin porción; sin nada, null", () => {
    expect(mergePrefill(OFF, null)).toEqual({ ...OFF, defaultServingG: null });
    expect(mergePrefill(null, null)).toBeNull();
  });
});
