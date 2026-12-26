import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { notFound, redirect } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { LabelPhotoWriteError } from "@/llm/label-images";
import { GENERIC_ERROR, invalidInput, toActionError } from "@/server/errors";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("toActionError", () => {
  it("muestra los mensajes de los servicios", () => {
    expect(toActionError(new Error("Los gramos tienen que ser mayores que cero"))).toEqual({
      ok: false,
      error: "Los gramos tienen que ser mayores que cero",
    });
  });

  it("oculta y loguea los errores de SQLite", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Database.SqliteError("UNIQUE constraint failed: goals.effective_from", "SQLITE_CONSTRAINT_UNIQUE");
    expect(toActionError(err)).toEqual({ ok: false, error: GENERIC_ERROR });
    expect(log).toHaveBeenCalledWith("[action]", err);
  });

  it("oculta cualquier otro error que no sea un Error común", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(toActionError(new TypeError("Cannot read properties of undefined"))).toEqual({ ok: false, error: GENERIC_ERROR });
    expect(toActionError("texto suelto")).toEqual({ ok: false, error: GENERIC_ERROR });
  });

  it("oculta y loguea un error de fs de verdad: es un Error común, pero trae la ruta", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let real: unknown;
    try {
      readFileSync(path.join(os.tmpdir(), "fit-no-existe", "etiquetas", "1.jpg"));
    } catch (err) {
      real = err;
    }
    expect(Object.getPrototypeOf(real)).toBe(Error.prototype);
    expect(toActionError(real)).toEqual({ ok: false, error: GENERIC_ERROR });
    expect(log).toHaveBeenCalledWith("[action]", real);
  });

  it("oculta un Error común con code o con syscall (errores de sistema de Node)", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const withCode = Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    const withSyscall = Object.assign(new Error("mkdir '/data/etiquetas'"), { syscall: "mkdir" });
    expect(toActionError(withCode)).toEqual({ ok: false, error: GENERIC_ERROR });
    expect(toActionError(withSyscall)).toEqual({ ok: false, error: GENERIC_ERROR });
    expect(log).toHaveBeenCalledWith("[action]", withCode);
    expect(log).toHaveBeenCalledWith("[action]", withSyscall);
  });

  it("oculta y loguea la foto que no se pudo guardar", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new LabelPhotoWriteError("No se pudo guardar la foto", { cause: new Error("EEXIST") });
    expect(toActionError(err)).toEqual({ ok: false, error: GENERIC_ERROR });
    expect(log).toHaveBeenCalledWith("[action]", err);
  });
});

describe("toActionError con los errores reales de Next", () => {
  it("no se traga un redirect() tirado dentro de un try", () => {
    expect(() => {
      try {
        redirect("/hoy");
      } catch (err) {
        return toActionError(err);
      }
    }).toThrow("NEXT_REDIRECT");
  });

  it("no se traga un notFound() tirado dentro de un try", () => {
    expect(() => {
      try {
        notFound();
      } catch (err) {
        return toActionError(err);
      }
    }).toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("un Error común sigue mostrando su mensaje", () => {
    expect(toActionError(new Error("mensaje"))).toEqual({ ok: false, error: "mensaje" });
  });
});

describe("invalidInput", () => {
  it("devuelve el primer mensaje y uno por campo", () => {
    const schema = z.object({ a: z.string({ error: "Falta a" }), b: z.string({ error: "Falta b" }) });
    const parsed = schema.safeParse({});
    if (parsed.success) throw new Error("tenía que fallar");
    expect(invalidInput(parsed.error)).toEqual({
      ok: false,
      error: "Falta a",
      fieldErrors: { a: "Falta a", b: "Falta b" },
    });
  });
});
