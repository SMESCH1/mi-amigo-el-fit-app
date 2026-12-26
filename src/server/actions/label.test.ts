import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { llmJobs } from "@/db/schema";
import { LABEL_MAX_BYTES } from "@/lib/label-limits";
import { defaultLabelsDir, LabelPhotoWriteError } from "@/llm/label-images";
import { parseLabelContext } from "@/llm/label-job";
import { readLabelAction } from "@/server/actions/label";
import { GENERIC_ERROR } from "@/server/errors";
import { fakeJpeg } from "@/test/factories";
import { expectRedirect, form, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;
let root: string;

/** Base en memoria y, para las fotos, una carpeta temporal: DATABASE_PATH solo decide dónde va etiquetas/. */
function reset() {
  const db = resetNextMocks();
  vi.stubEnv("DATABASE_PATH", path.join(root, "fit.db"));
  return db;
}

const jpeg = (bytes = fakeJpeg(2000), name = "etiqueta.jpg") => new File([bytes], name, { type: "image/jpeg" });
function withPhoto(values: Record<string, string>, photo: Blob | string = jpeg()) {
  const data = form(values);
  data.set("foto", photo);
  return data;
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "fit-accion-etiqueta-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe("readLabelAction", () => {
  it("guarda la foto con el id del job, crea el job label con de dónde viene y vuelve al alta con ?etiqueta=", async () => {
    const db = reset();
    const url = await expectRedirect(() =>
      readLabelAction(IDLE, withPhoto({ codigo: "7790000000010", fecha: "2026-11-12", comida: "merienda" })),
    );
    const job = db.select().from(llmJobs).get();
    expect(url).toBe(`/nuevo-alimento?etiqueta=${job?.id}`);
    expect(job).toMatchObject({ kind: "label", status: "pending", attempts: 0 });
    expect(parseLabelContext(job?.inputText ?? "")).toEqual({ codigo: "7790000000010", fecha: "2026-11-12", comida: "merienda" });
    expect(readdirSync(defaultLabelsDir())).toEqual([`${job?.id}.jpg`]);
  });

  it("el nombre del archivo nunca sale del formulario", async () => {
    const db = reset();
    await expectRedirect(() => readLabelAction(IDLE, withPhoto({ id: "999", nombre: "../../fit.db" }, jpeg(fakeJpeg(2000), "../../fit.db"))));
    const job = db.select().from(llmJobs).get();
    expect(job?.id).not.toBe(999);
    expect(readdirSync(defaultLabelsDir())).toEqual([`${job?.id}.jpg`]);
    expect(readdirSync(root).sort()).toEqual(["etiquetas"]);
  });

  it("sin foto, con algo que no es JPEG o con una muy pesada, avisa y no crea nada", async () => {
    const db = reset();
    expect(await readLabelAction(IDLE, form({}))).toMatchObject({ ok: false, error: "Falta la foto" });
    expect(await readLabelAction(IDLE, withPhoto({}, "texto"))).toMatchObject({ ok: false, error: "Falta la foto" });
    expect(await readLabelAction(IDLE, withPhoto({}, jpeg(new Uint8Array(500), "x.png")))).toMatchObject({
      ok: false,
      error: "La foto tiene que ser un JPEG.",
    });
    expect(await readLabelAction(IDLE, withPhoto({}, jpeg(fakeJpeg(LABEL_MAX_BYTES + 1))))).toMatchObject({
      ok: false,
      error: "La foto pesa demasiado. Probá de nuevo.",
    });
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });

  it("si la foto no se puede guardar en disco, mensaje genérico y al log, sin la ruta ni el job", async () => {
    const db = reset();
    writeFileSync(path.join(root, "etiquetas"), "no soy una carpeta"); // mkdir de etiquetas/ da EEXIST
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await readLabelAction(IDLE, withPhoto({}));
    expect(result).toEqual({ ok: false, error: GENERIC_ERROR });
    expect(log).toHaveBeenCalledWith("[action]", expect.any(LabelPhotoWriteError));
    expect(JSON.stringify(result)).not.toContain("etiquetas");
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });

  it("un código inválido avisa como en el alta", async () => {
    reset();
    expect(await readLabelAction(IDLE, withPhoto({ codigo: "123" }))).toMatchObject({ ok: false, error: "Ese código no es válido: revisá los números" });
  });
});
