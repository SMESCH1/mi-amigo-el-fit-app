import { afterEach, describe, expect, it, vi } from "vitest";
const getAppDbMock = vi.hoisted(() => vi.fn());
vi.mock("@/server/db", async () => {
  const actual = await vi.importActual<typeof import("@/server/db")>("@/server/db");
  getAppDbMock.mockImplementation(actual.getAppDb);
  return { getAppDb: getAppDbMock };
});

import { register } from "@/instrumentation";

const globalForDb = globalThis as { __miAmigoElFitDb?: unknown };

afterEach(() => {
  vi.restoreAllMocks();
  getAppDbMock.mockClear();
  vi.unstubAllEnvs();
  delete globalForDb.__miAmigoElFitDb;
});

describe("register", () => {
  it("en Node abre y migra la base antes del primer request", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("DATABASE_PATH", ":memory:");
    await register();
    expect(globalForDb.__miAmigoElFitDb).toBeDefined();
  });

  it("en el runtime edge no toca la base", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.stubEnv("DATABASE_PATH", ":memory:");
    await register();
    expect(globalForDb.__miAmigoElFitDb).toBeUndefined();
  });

  it("durante el build no abre la base", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    await register();
    expect(getAppDbMock).not.toHaveBeenCalled();
  });

  it("si no puede migrar, loguea y termina el proceso con código 1", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const boom = new Error("disco lleno");
    getAppDbMock.mockImplementationOnce(() => {
      throw boom;
    });
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await register();
    expect(log).toHaveBeenCalledWith("[instrumentation] no se pudo abrir o migrar la base", boom);
    expect(exit).toHaveBeenCalledWith(1);
  });
});
