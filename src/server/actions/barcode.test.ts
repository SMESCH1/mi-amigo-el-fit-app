import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { putCachedOff } from "@/foods/off-cache";
import { findBySourceRef } from "@/foods/repo";
import { resolveBarcodeAction } from "@/server/actions/barcode";
import { createFoodAction } from "@/server/actions/foods";
import { makeFood } from "@/test/factories";
import { expectRedirect, form, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;
const CODE = "7791234567898";
const DAY = "2026-11-12";
const RAW = {
  product_name: "Galletitas de prueba",
  nutriments: { "energy-kcal_100g": 420, proteins_100g: 9.5, carbohydrates_100g: 70, fat_100g: 11 },
};
const fields = (codigo: string) => form({ fecha: DAY, comida: "merienda", codigo });

beforeEach(() => {
  resetNextMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("resolveBarcodeAction", () => {
  it("con un alimento propio con ese código, va a sus gramos", async () => {
    const db = resetNextMocks();
    const yogur = makeFood(db, { name: "Yogur", sourceRef: CODE });
    expect(await expectRedirect(() => resolveBarcodeAction(IDLE, fields(CODE)))).toBe(`/agregar/${yogur.id}?fecha=${DAY}&comida=merienda`);
  });

  it("con el producto de OFF en la cache, crea el alimento y va a sus gramos", async () => {
    const db = resetNextMocks();
    putCachedOff(db, CODE, { found: true, raw: RAW });
    const url = await expectRedirect(() => resolveBarcodeAction(IDLE, fields(CODE)));
    const food = findBySourceRef(db, "off", CODE);
    expect(food).toMatchObject({ name: "Galletitas de prueba", source: "off" });
    expect(url).toBe(`/agregar/${food?.id}?fecha=${DAY}&comida=merienda`);
  });

  it("si OFF no lo tiene, va al alta con el código", async () => {
    const db = resetNextMocks();
    putCachedOff(db, CODE, { found: false });
    expect(await expectRedirect(() => resolveBarcodeAction(IDLE, fields(CODE)))).toBe(
      `/nuevo-alimento?codigo=${CODE}&fecha=${DAY}&comida=merienda`,
    );
  });

  it("si OFF no responde, va al alta avisando", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await expectRedirect(() => resolveBarcodeAction(IDLE, fields(CODE)))).toBe(
      `/nuevo-alimento?codigo=${CODE}&fecha=${DAY}&comida=merienda&sinConexion=1`,
    );
  });

  it("un código mal escrito no consulta nada", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const message = "Ese código no es válido: revisá los números";
    expect(await resolveBarcodeAction(IDLE, fields("7791234567890"))).toEqual({ ok: false, error: message, fieldErrors: { codigo: message } });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("createFoodAction desde el escáner", () => {
  const LABEL = { name: "Alfajor de prueba", kcal: "450", proteinG: "5", carbsG: "60", fatG: "20" };

  it("asocia el código y vuelve a los gramos de esa comida", async () => {
    const db = resetNextMocks();
    const url = await expectRedirect(() => createFoodAction(IDLE, form({ ...LABEL, codigo: CODE, fecha: DAY, comida: "merienda" })));
    const food = findBySourceRef(db, "custom", CODE);
    expect(food).toMatchObject({ name: "Alfajor de prueba", source: "custom" });
    expect(url).toBe(`/agregar/${food?.id}?fecha=${DAY}&comida=merienda`);
  });

  it("no repite un código propio", async () => {
    const db = resetNextMocks();
    makeFood(db, { name: "Otro", sourceRef: CODE });
    const message = "Ya tenés un alimento con ese código";
    expect(await createFoodAction(IDLE, form({ ...LABEL, codigo: CODE }))).toEqual({ ok: false, error: message, fieldErrors: { codigo: message } });
  });
});
