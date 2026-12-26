import { mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LABEL_MAX_BYTES } from "@/lib/label-limits";
import {
  checkLabelPhoto, defaultLabelsDir, labelImagePath, labelsDirFor, LabelPhotoWriteError, readLabelImage, removeLabelImage, removeStaleLabelImages,
  writeLabelImage,
} from "@/llm/label-images";
import { fakeJpeg } from "@/test/factories";

const dirs: string[] = [];
function tempDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "fit-etiquetas-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Le pone a un archivo una fecha de modificación de hace `minutes` minutos. */
function age(file: string, minutes: number) {
  const when = new Date(Date.now() - minutes * 60_000);
  utimesSync(file, when, when);
}

describe("dónde va la foto", () => {
  it("en etiquetas/, al lado de la base", () => {
    expect(labelsDirFor("/data/fit.db")).toBe(path.join("/data", "etiquetas"));
    vi.stubEnv("DATABASE_PATH", "/data/fit.db");
    expect(defaultLabelsDir()).toBe(path.join("/data", "etiquetas"));
  });

  it("el nombre sale del id del job y la ruta queda dentro de la carpeta", () => {
    const dir = tempDir();
    expect(labelImagePath(dir, 12)).toBe(path.join(path.resolve(dir), "12.jpg"));
    for (const bad of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => labelImagePath(dir, bad)).toThrow("Id de job inválido");
    }
  });
});

describe("escribir, leer y borrar", () => {
  it("crea la carpeta, escribe con un temporal y la lee igual; si no está, null", () => {
    const dir = path.join(tempDir(), "etiquetas");
    const bytes = fakeJpeg(2000);
    writeLabelImage(dir, 7, bytes);
    expect(readLabelImage(dir, 7)?.equals(Buffer.from(bytes))).toBe(true);
    expect(readdirSync(dir)).toEqual(["7.jpg"]);
    expect(readLabelImage(dir, 8)).toBeNull();
  });

  it.skipIf(process.platform === "win32")("la carpeta queda 700 y la foto 600", () => {
    const dir = path.join(tempDir(), "etiquetas");
    writeLabelImage(dir, 7, fakeJpeg());
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(labelImagePath(dir, 7)).mode & 0o777).toBe(0o600);
  });

  it("un temporal de una escritura revertida con el mismo id no bloquea la foto siguiente", () => {
    const dir = path.join(tempDir(), "etiquetas");
    writeLabelImage(dir, 7, fakeJpeg());
    rmSync(path.join(dir, "7.jpg"));
    writeFileSync(path.join(dir, "7.jpg.tmp"), "resto"); // el id 7 volvió con el rollback y quedó su temporal
    const bytes = fakeJpeg(3000);
    writeLabelImage(dir, 7, bytes);
    expect(readLabelImage(dir, 7)?.equals(Buffer.from(bytes))).toBe(true);
    expect(readdirSync(dir)).toEqual(["7.jpg"]);
  });

  it("si no se puede escribir, la carpeta incluida, tira LabelPhotoWriteError con el error de fs en cause", () => {
    const root = tempDir();
    writeFileSync(path.join(root, "etiquetas"), "no soy una carpeta");
    let thrown: unknown;
    try {
      writeLabelImage(path.join(root, "etiquetas"), 7, fakeJpeg());
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(LabelPhotoWriteError);
    expect((thrown as Error).message).toBe("No se pudo guardar la foto");
    expect(((thrown as Error).cause as NodeJS.ErrnoException).code).toBe("EEXIST");
    expect(readdirSync(root)).toEqual(["etiquetas"]);
  });

  it("borrar se lleva también el temporal y no tira error si ya no hay nada", () => {
    const dir = tempDir();
    writeLabelImage(dir, 7, fakeJpeg());
    writeFileSync(path.join(dir, "7.jpg.tmp"), "resto");
    removeLabelImage(dir, 7);
    removeLabelImage(dir, 7);
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("checkLabelPhoto", () => {
  it("acepta un JPEG dentro del tope; rechaza una vacía, una pesada o de otro formato", () => {
    expect(checkLabelPhoto(fakeJpeg())).toBeNull();
    expect(checkLabelPhoto(new Uint8Array(10))).toBe("La foto llegó vacía. Probá de nuevo.");
    expect(checkLabelPhoto(fakeJpeg(LABEL_MAX_BYTES + 1))).toBe("La foto pesa demasiado. Probá de nuevo.");
    const png = new Uint8Array(300);
    png.set([0x89, 0x50, 0x4e, 0x47], 0);
    expect(checkLabelPhoto(png)).toBe("La foto tiene que ser un JPEG.");
  });
});

describe("removeStaleLabelImages", () => {
  it("borra las fotos viejas que no son de un job activo y los restos; deja las activas y las recién escritas", () => {
    const dir = tempDir();
    for (const id of [1, 2, 3]) writeLabelImage(dir, id, fakeJpeg());
    writeFileSync(path.join(dir, "4.jpg.tmp"), "resto");
    writeFileSync(path.join(dir, "otra-cosa"), "resto");
    for (const name of ["1.jpg", "2.jpg", "4.jpg.tmp", "otra-cosa"]) age(path.join(dir, name), 30);
    // 1: de un job activo. 2: vieja y sin job activo. 3: recién escrita, puede ser de un job que la app todavía no confirmó.
    expect(removeStaleLabelImages(dir, new Set([1]), 10 * 60_000)).toBe(3);
    expect(readdirSync(dir).sort()).toEqual(["1.jpg", "3.jpg"]);
  });

  it("sin la carpeta, no borra nada", () => {
    expect(removeStaleLabelImages(path.join(tempDir(), "no-existe"), new Set(), 0)).toBe(0);
  });

  it("si la carpeta no se puede leer, tira: el worker lo loguea en vez de callárselo", () => {
    const notADir = path.join(tempDir(), "archivo");
    writeFileSync(notADir, "no soy una carpeta");
    let code: unknown;
    try {
      removeStaleLabelImages(notADir, new Set(), 0);
    } catch (err) {
      code = (err as NodeJS.ErrnoException).code;
    }
    expect(code).toBe("ENOTDIR");
  });
});
