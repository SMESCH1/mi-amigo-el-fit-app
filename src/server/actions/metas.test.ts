import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { latestWeight, listWeights, logWeight } from "@/body/service";
import { getGoalsForDate, getProfile } from "@/profile/service";
import { saveGoalsAction, saveProfileAction } from "@/server/actions/metas";
import { form, refreshMock, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;
const TODAY = "2026-11-10";
const PROFILE_FORM = {
  sex: "hombre", birthDate: "1996-11-10", heightCm: "180", activityLevel: "moderada", objective: "bajar", weightKg: "80",
};

beforeEach(() => {
  resetNextMocks();
  // 12:00 en Buenos Aires: todayAR() da 2026-11-10.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-10T15:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("saveProfileAction", () => {
  it("guarda el perfil y el peso de hoy, y refresca", async () => {
    const db = resetNextMocks();
    expect(await saveProfileAction(IDLE, form(PROFILE_FORM))).toEqual({ ok: true });
    expect(getProfile(db)).toMatchObject({ sex: "hombre", heightCm: 180, objective: "bajar" });
    expect(latestWeight(db, TODAY)).toMatchObject({ date: TODAY, kg: 80 });
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("si el perfil no valida, no guarda el peso", async () => {
    const db = resetNextMocks();
    const result = await saveProfileAction(IDLE, form({ ...PROFILE_FORM, birthDate: "2024-01-01" }));
    expect(result).toEqual({ ok: false, error: "La edad tiene que estar entre 10 y 120 años" });
    expect(latestWeight(db, TODAY)).toBeUndefined();
  });

  it("sin peso nuevo usa el último registrado y no suma un punto al historial", async () => {
    const db = resetNextMocks();
    logWeight(db, "2026-11-01", 81);
    expect(await saveProfileAction(IDLE, form({ ...PROFILE_FORM, weightKg: "" }))).toEqual({ ok: true });
    expect(getProfile(db)).toMatchObject({ objective: "bajar" });
    expect(listWeights(db, "2026-01-01", "2026-12-31").map((w) => w.date)).toEqual(["2026-11-01"]);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("sin ningún peso registrado, lo pide y no guarda el perfil", async () => {
    const db = resetNextMocks();
    const missing = "Falta el peso: cargalo acá o en Progreso";
    expect(await saveProfileAction(IDLE, form({ ...PROFILE_FORM, weightKg: "" }))).toEqual({
      ok: false,
      error: missing,
      fieldErrors: { weightKg: missing },
    });
    expect(getProfile(db)).toBeUndefined();
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

describe("saveGoalsAction", () => {
  it("con los valores sugeridos guarda source calculated, vigente desde hoy", async () => {
    const db = resetNextMocks();
    await saveProfileAction(IDLE, form(PROFILE_FORM));
    const result = await saveGoalsAction(IDLE, form({ kcal: "2207", proteinG: "144", carbsG: "271", fatG: "61", waterMl: "2800" }));
    expect(result).toEqual({ ok: true });
    expect(getGoalsForDate(db, TODAY)).toMatchObject({ effectiveFrom: TODAY, kcal: 2207, source: "calculated" });
  });

  it("si se tocó un valor guarda source manual, sin importar lo que mande el formulario", async () => {
    const db = resetNextMocks();
    await saveProfileAction(IDLE, form(PROFILE_FORM));
    await saveGoalsAction(IDLE, form({ kcal: "2000", proteinG: "144", carbsG: "271", fatG: "61", waterMl: "2800", source: "calculated" }));
    expect(getGoalsForDate(db, TODAY)).toMatchObject({ kcal: 2000, source: "manual" });
  });

  it("valida los números", async () => {
    expect(await saveGoalsAction(IDLE, form({ kcal: "0", proteinG: "1", carbsG: "1", fatG: "1", waterMl: "1" }))).toMatchObject({
      ok: false,
      error: "Las calorías tienen que estar entre 1 y 10000",
    });
  });
});
