import { beforeEach, describe, expect, it, vi } from "vitest";
import { todayAR } from "@/lib/dates";
import { getGoalsForDate } from "@/profile/service";
import { applyMeasuredGoalsAction } from "@/server/actions/gasto";
import { makeBodyProfile, makeTdeeHistory } from "@/test/factories";
import { form, refreshMock, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;

/** Perfil (bajar suave) y 6 semanas de historia con 2400 kcal y peso estable: gasto medido 2400, la propuesta da 2160. */
function setup() {
  const db = resetNextMocks();
  makeBodyProfile(db);
  makeTdeeHistory(db, { today: todayAR(), kcal: 2400 });
  return db;
}

beforeEach(() => {
  resetNextMocks();
});

describe("applyMeasuredGoalsAction", () => {
  it("deja las metas desde hoy con lo que calcula el servidor, no con lo que mande el formulario, y refresca", async () => {
    const db = setup();
    expect(await applyMeasuredGoalsAction(IDLE, form({ kcal: "2160", proteinG: "999", source: "manual" }))).toEqual({ ok: true });
    expect(getGoalsForDate(db, todayAR())).toMatchObject({ kcal: 2160, proteinG: 144, carbsG: 261, fatG: 60, waterMl: 2800, source: "calculated" });
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("si el gasto cambió desde que se mostró, no guarda, lo dice y refresca para mostrar el número nuevo (H32)", async () => {
    const db = setup();
    expect(await applyMeasuredGoalsAction(IDLE, form({ kcal: "2100" }))).toEqual({
      ok: false,
      error: "El gasto estimado cambió: mirá el número nuevo antes de usarlo",
    });
    expect(getGoalsForDate(db, todayAR())).toBeUndefined();
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("valida las kcal", async () => {
    setup();
    expect(await applyMeasuredGoalsAction(IDLE, form({ kcal: "mucho" }))).toMatchObject({ ok: false, error: "Las calorías no son válidas" });
  });
});
