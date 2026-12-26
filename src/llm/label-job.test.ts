import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { llmJobs } from "@/db/schema";
import { claimNextJob, createParseJob, failJob, requeueStaleJobs } from "@/llm/jobs";
import { labelImagePath, LabelPhotoWriteError, readLabelImage, removeLabelImage } from "@/llm/label-images";
import {
  createLabelJob, findLabelJob, InterruptedLabelError, LABEL_JOB_MEAL, MissingLabelPhotoError, parseLabelContext, processLabelJob, REPLACED_LABEL,
  sweepLabels, UnreadableLabelError,
} from "@/llm/label-job";
import { LABEL_SYSTEM, LABEL_USER } from "@/llm/label-reading";
import { InvalidLlmResponseError, type LlmProvider, type LlmRequest } from "@/llm/provider";
import { testDb } from "@/test/db";
import { fakeJpeg } from "@/test/factories";

const T0 = new Date("2026-11-12T15:00:00.000Z"); // 12:00 en Argentina
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const CONTEXT = { codigo: "7790000000010", fecha: "2026-11-12", comida: "merienda" } as const;
const NO_CONTEXT = { codigo: null, fecha: null, comida: null };
/** La barrita de e2e/fixtures/etiqueta-prueba.jpg, por porción. */
const READING = {
  legible: true, nombre: "Barrita de prueba", marca: "Marca Foto", base: "porcion", porcion_g: 25, kcal: 113, proteina: 1.5, carbohidratos: 15, grasa: 5,
};
const VALUES = { name: "Barrita de prueba", brand: "Marca Foto", servingG: 25, kcal: 452, proteinG: 6, carbsG: 60, fatG: 20 };

const roots: string[] = [];
function tempRoot() {
  const root = mkdtempSync(path.join(os.tmpdir(), "fit-label-job-"));
  roots.push(root);
  return root;
}
/** Una carpeta de etiquetas que todavía no existe: la crea la primera foto. */
const labelsDir = () => path.join(tempRoot(), "etiquetas");
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function age(file: string, minutes: number) {
  const when = new Date(Date.now() - minutes * 60_000);
  utimesSync(file, when, when);
}

/** Proveedor que responde en orden lo que se le pasa, y registra los pedidos. */
function scripted(...answers: unknown[]): LlmProvider & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  return {
    name: "scripted",
    requests,
    async complete(request) {
      requests.push(request);
      if (answers.length === 0) throw new Error("sin respuestas");
      return answers.shift();
    },
  };
}

function claimedLabel(db: ReturnType<typeof testDb>, dir: string, image = fakeJpeg(2000)) {
  const created = createLabelJob(db, dir, { image, context: CONTEXT, now: T0 });
  const job = claimNextJob(db, T0);
  if (job?.id !== created.id) throw new Error("no se tomó el job");
  return job;
}

describe("createLabelJob", () => {
  it("crea un job label con de dónde viene en input_text, la comida fija, y la foto con el id como nombre", () => {
    const db = testDb();
    const dir = labelsDir();
    const image = fakeJpeg(2000);
    const job = createLabelJob(db, dir, { image, context: CONTEXT, now: T0 });
    expect(job).toMatchObject({ kind: "label", status: "pending", attempts: 0, date: "2026-11-12", meal: LABEL_JOB_MEAL });
    expect(parseLabelContext(job.inputText)).toEqual(CONTEXT);
    expect(readLabelImage(dir, job.id)?.equals(Buffer.from(image))).toBe(true);
    expect(findLabelJob(db, job.id)?.id).toBe(job.id);
  });

  it("sin de dónde viene también: el alta desde Ajustes", () => {
    const db = testDb();
    const job = createLabelJob(db, labelsDir(), { image: fakeJpeg(), context: NO_CONTEXT });
    expect(parseLabelContext(job.inputText)).toEqual(NO_CONTEXT);
  });

  it("rechaza una foto que no es JPEG o un contexto inválido, sin crear el job ni la foto", () => {
    const db = testDb();
    const dir = labelsDir();
    expect(() => createLabelJob(db, dir, { image: new Uint8Array(500), context: CONTEXT })).toThrow("La foto tiene que ser un JPEG.");
    expect(() => createLabelJob(db, dir, { image: fakeJpeg(), context: { ...CONTEXT, fecha: "2026-13-01" } })).toThrow();
    expect(db.select().from(llmJobs).all()).toEqual([]);
    expect(existsSync(dir)).toBe(false);
  });

  it("si la foto no se puede escribir, el job no queda: van en la misma transacción", () => {
    const db = testDb();
    const notADir = path.join(tempRoot(), "archivo");
    writeFileSync(notADir, "no soy una carpeta");
    expect(() => createLabelJob(db, notADir, { image: fakeJpeg(), context: CONTEXT })).toThrow(LabelPhotoWriteError);
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });

  it("una foto nueva reemplaza a la pendiente: la anterior falla y su foto se borra; la que se está leyendo y los textos siguen", () => {
    const db = testDb();
    const dir = labelsDir();
    const text = createParseJob(db, { text: "pan", date: "2026-11-12", meal: "cena", now: T0 });
    const first = createLabelJob(db, dir, { image: fakeJpeg(), context: CONTEXT, now: at(1) });
    const second = createLabelJob(db, dir, { image: fakeJpeg(), context: CONTEXT, now: at(2) });
    expect(findLabelJob(db, first.id)).toMatchObject({ status: "failed", lastError: REPLACED_LABEL });
    expect(existsSync(labelImagePath(dir, first.id))).toBe(false);
    expect(findLabelJob(db, second.id)?.status).toBe("pending");
    expect(existsSync(labelImagePath(dir, second.id))).toBe(true);

    // El worker toma el texto y después la segunda: una en curso no se reemplaza.
    claimNextJob(db, at(3));
    expect(claimNextJob(db, at(3))?.id).toBe(second.id);
    const third = createLabelJob(db, dir, { image: fakeJpeg(), context: CONTEXT, now: at(4) });
    expect(findLabelJob(db, second.id)?.status).toBe("running");
    expect(existsSync(labelImagePath(dir, second.id))).toBe(true);
    expect(findLabelJob(db, third.id)?.status).toBe("pending");
    expect(db.select().from(llmJobs).all().find((j) => j.id === text.id)?.status).toBe("running");
  });

  it("si la foto nueva no se puede escribir, la pendiente anterior queda como estaba", () => {
    const db = testDb();
    const dir = labelsDir();
    const first = createLabelJob(db, dir, { image: fakeJpeg(), context: CONTEXT, now: T0 });
    const notADir = path.join(tempRoot(), "archivo");
    writeFileSync(notADir, "no soy una carpeta");
    expect(() => createLabelJob(db, notADir, { image: fakeJpeg(), context: CONTEXT, now: at(1) })).toThrow(LabelPhotoWriteError);
    expect(db.select().from(llmJobs).all()).toMatchObject([{ id: first.id, status: "pending", lastError: null }]);
    expect(existsSync(labelImagePath(dir, first.id))).toBe(true);
  });

  it("findLabelJob no devuelve un texto libre", () => {
    const db = testDb();
    const text = createParseJob(db, { text: "pan", date: "2026-11-12", meal: "cena" });
    expect(findLabelJob(db, text.id)).toBeUndefined();
    expect(findLabelJob(db, 999)).toBeUndefined();
  });
});

describe("parseLabelContext", () => {
  it("con algo roto o que no cumple, vacío: el alta anda igual, sin volver a la comida", () => {
    expect(parseLabelContext("{roto")).toEqual(NO_CONTEXT);
    expect(parseLabelContext(JSON.stringify({ codigo: "abc", fecha: null, comida: null }))).toEqual(NO_CONTEXT);
    expect(parseLabelContext(JSON.stringify({ ...CONTEXT, comida: "brunch" }))).toEqual(NO_CONTEXT);
  });
});

describe("processLabelJob", () => {
  it("manda la foto como JPEG en base64, deja el job done con los valores por 100 g y borra la foto", async () => {
    const db = testDb();
    const dir = labelsDir();
    const image = fakeJpeg(2000);
    const job = claimedLabel(db, dir, image);
    const provider = scripted(READING);
    expect(await processLabelJob(db, job, provider, dir)).toEqual(VALUES);
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0]).toMatchObject({
      system: LABEL_SYSTEM,
      user: LABEL_USER,
      image: { mediaType: "image/jpeg", base64: Buffer.from(image).toString("base64") },
    });
    const row = db.select().from(llmJobs).get();
    expect(row?.status).toBe("done");
    expect(JSON.parse(row?.resultJson ?? "null")).toEqual(VALUES);
    expect(existsSync(labelImagePath(dir, job.id))).toBe(false);
  });

  it("si la respuesta no valida, reintenta una vez con el error y la misma foto", async () => {
    const db = testDb();
    const dir = labelsDir();
    const job = claimedLabel(db, dir);
    const provider = scripted({ legible: true }, READING);
    expect(await processLabelJob(db, job, provider, dir)).toEqual(VALUES);
    expect(provider.requests[1].user).toMatch(/no validó: .*(nombre|kcal)/);
    expect(provider.requests[1].image).toEqual(provider.requests[0].image);
  });

  it("si no valida dos veces, InvalidLlmResponseError: no queda done y la foto se borra", async () => {
    const db = testDb();
    const dir = labelsDir();
    const job = claimedLabel(db, dir);
    const sinPorcion = { ...READING, porcion_g: null };
    await expect(processLabelJob(db, job, scripted(sinPorcion, sinPorcion), dir)).rejects.toThrow(
      new InvalidLlmResponseError("La respuesta del modelo no validó dos veces"),
    );
    expect(db.select().from(llmJobs).get()?.status).toBe("running");
    expect(existsSync(labelImagePath(dir, job.id))).toBe(false);
  });

  it("si pasada a 100 g queda fuera de los topes, reintenta una vez en los términos de la respuesta, no con los de la app", async () => {
    const db = testDb();
    const dir = labelsDir();
    const job = claimedLabel(db, dir);
    const provider = scripted({ ...READING, carbohidratos: 30 }, READING);
    expect(await processLabelJob(db, job, provider, dir)).toEqual(VALUES);
    expect(provider.requests).toHaveLength(2);
    const retry = provider.requests[1].user;
    expect(retry).toContain("Pasado a 100 g, tu respuesta anterior da carbohidratos 120 g, imposible: revisá porcion_g y los números de la foto");
    expect(retry).toContain('si no se leen con seguridad, devolvé {"legible": false}');
    expect(retry).not.toMatch(/carbsG|no validó|Too big/);
    expect(provider.requests[1].image).toEqual(provider.requests[0].image);
  });

  it("si vuelve a quedar fuera de los topes, InvalidLlmResponseError con el motivo, después de dos llamadas", async () => {
    const db = testDb();
    const dir = labelsDir();
    const job = claimedLabel(db, dir);
    const tooMuch = { ...READING, carbohidratos: 30 };
    const provider = scripted(tooMuch, tooMuch, READING);
    await expect(processLabelJob(db, job, provider, dir)).rejects.toThrow(
      new InvalidLlmResponseError("Pasados a 100 g, los valores quedan fuera de rango"),
    );
    expect(provider.requests).toHaveLength(2);
    expect(existsSync(labelImagePath(dir, job.id))).toBe(false);
  });

  it("un exceso de redondeo de hasta el 3 % se recorta al tope sin reintentar", async () => {
    const db = testDb();
    const dir = labelsDir();
    const job = claimedLabel(db, dir);
    const provider = scripted({ ...READING, porcion_g: 13, kcal: 118, proteina: 0, carbohidratos: 0, grasa: 13 });
    expect(await processLabelJob(db, job, provider, dir)).toMatchObject({ kcal: 900, fatG: 100, servingG: 13 });
    expect(provider.requests).toHaveLength(1);
  });

  it("'no se puede leer' no se reintenta: UnreadableLabelError, con una sola llamada", async () => {
    const db = testDb();
    const dir = labelsDir();
    const job = claimedLabel(db, dir);
    const provider = scripted({ legible: false });
    await expect(processLabelJob(db, job, provider, dir)).rejects.toThrow(UnreadableLabelError);
    expect(provider.requests).toHaveLength(1);
    expect(existsSync(labelImagePath(dir, job.id))).toBe(false);
  });

  it("un error del proveedor sale tal cual, y la foto se borra igual", async () => {
    const db = testDb();
    const dir = labelsDir();
    const job = claimedLabel(db, dir);
    const provider: LlmProvider = {
      name: "x",
      complete: vi.fn(async () => {
        throw new Error("timeout");
      }),
    };
    await expect(processLabelJob(db, job, provider, dir)).rejects.toThrow("timeout");
    expect(existsSync(labelImagePath(dir, job.id))).toBe(false);
  });

  it("sin la foto, MissingLabelPhotoError y no llama al modelo", async () => {
    const db = testDb();
    const dir = labelsDir();
    const job = claimedLabel(db, dir);
    removeLabelImage(dir, job.id);
    const provider = scripted(READING);
    await expect(processLabelJob(db, job, provider, dir)).rejects.toThrow(MissingLabelPhotoError);
    expect(provider.requests).toEqual([]);
  });

  it("si el worker se cortó leyéndola y el job volvió de la cola, falla sin volver a llamar a Claude y borra la foto", async () => {
    const db = testDb();
    const dir = labelsDir();
    claimedLabel(db, dir); // el worker la tomó y lo mató un deploy: el finally no corrió
    requeueStaleJobs(db, T0, 0); // al arrancar
    const again = claimNextJob(db, T0);
    if (!again) throw new Error("no se volvió a tomar el job");
    expect(again.attempts).toBe(2);
    expect(existsSync(labelImagePath(dir, again.id))).toBe(true);
    const provider = scripted(READING);
    await expect(processLabelJob(db, again, provider, dir)).rejects.toThrow(InterruptedLabelError);
    expect(provider.requests).toEqual([]);
    expect(existsSync(labelImagePath(dir, again.id))).toBe(false);
  });

  it("si el job ya no es de este worker, no lo completa (lease)", async () => {
    const db = testDb();
    const dir = labelsDir();
    const job = claimedLabel(db, dir);
    requeueStaleJobs(db, T0, 0);
    claimNextJob(db, T0); // lo tomó de nuevo: el lease viejo ya no vale
    await expect(processLabelJob(db, job, scripted(READING), dir)).rejects.toThrow(`El job ${job.id} ya no es de este worker`);
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "running", attempts: 2, resultJson: null });
  });
});

describe("sweepLabels", () => {
  it("una etiqueta que nadie tomó en una hora falla; antes de la hora, y los textos, no se tocan", () => {
    const db = testDb();
    const dir = labelsDir();
    // Una sola pendiente: la segunda foto la reemplazaría (createLabelJob).
    const label = createLabelJob(db, dir, { image: fakeJpeg(), context: CONTEXT, now: T0 });
    const text = createParseJob(db, { text: "pan", date: "2026-11-12", meal: "cena", now: T0 });
    expect(sweepLabels(db, dir, at(59)).expired).toBe(0);
    expect(findLabelJob(db, label.id)?.status).toBe("pending");
    expect(sweepLabels(db, dir, at(61)).expired).toBe(1);
    const rows = db.select().from(llmJobs).all();
    const row = (id: number) => rows.find((j) => j.id === id);
    expect(row(label.id)).toMatchObject({ status: "failed", lastError: "Nadie leyó la foto en una hora" });
    expect(row(text.id)?.status).toBe("pending");
  });

  it("borra las fotos viejas de jobs que ya no esperan y deja la del que espera", () => {
    const db = testDb();
    const dir = labelsDir();
    const failed = createLabelJob(db, dir, { image: fakeJpeg(), context: CONTEXT });
    // Falla antes de la segunda foto: si no, la segunda la reemplazaría y ya se habría llevado su foto.
    failJob(db, failed.id, "no se pudo leer");
    const waiting = createLabelJob(db, dir, { image: fakeJpeg(), context: CONTEXT });
    for (const job of [failed, waiting]) age(labelImagePath(dir, job.id), 30);
    expect(sweepLabels(db, dir)).toEqual({ expired: 0, removed: 1 });
    expect(existsSync(labelImagePath(dir, failed.id))).toBe(false);
    expect(existsSync(labelImagePath(dir, waiting.id))).toBe(true);
  });

  it("la foto de un job que requeueStaleJobs falla a las 24 horas se va en el próximo barrido", () => {
    const db = testDb();
    const dir = labelsDir();
    const job = createLabelJob(db, dir, { image: fakeJpeg(), context: CONTEXT, now: T0 });
    claimNextJob(db, T0);
    requeueStaleJobs(db, at(25 * 60));
    expect(db.select().from(llmJobs).get()?.status).toBe("failed");
    age(labelImagePath(dir, job.id), 30);
    expect(sweepLabels(db, dir).removed).toBe(1);
    expect(existsSync(labelImagePath(dir, job.id))).toBe(false);
  });
});
