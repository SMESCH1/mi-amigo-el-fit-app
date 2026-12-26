import { beforeEach, describe, expect, it, vi } from "vitest";
import { addEntry, getEntry, listDay } from "@/diary/entries";
import { listAliases } from "@/foods/repo";
import {
  addEntryAction, changeEntryFoodAction, confirmEntryAction, copyMealAction, deleteEntryAction, updateEntryGramsAction,
} from "@/server/actions/diary";
import { makeFood, makeParsedEntry } from "@/test/factories";
import { expectRedirect, form, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;
const DAY = "2026-11-10";

beforeEach(() => {
  resetNextMocks();
});

describe("addEntryAction", () => {
  it("redirige reemplazando la historia, para que Atrás no vuelva a la hoja", async () => {
    const db = resetNextMocks();
    const arroz = makeFood(db);
    const err = await addEntryAction(IDLE, form({ fecha: DAY, comida: "almuerzo", foodId: String(arroz.id), grams: "150" })).catch((e: unknown) => e);
    expect((err as { digest: string }).digest).toBe(`NEXT_REDIRECT;replace;/?fecha=${DAY};307;`);
  });

  it("carga la entrada en ok y vuelve a Hoy en esa fecha", async () => {
    const db = resetNextMocks();
    const arroz = makeFood(db);
    const url = await expectRedirect(() =>
      addEntryAction(IDLE, form({ fecha: DAY, comida: "almuerzo", foodId: String(arroz.id), grams: "150", status: "sin_revisar" })),
    );
    expect(url).toBe(`/?fecha=${DAY}`);
    expect(listDay(db, DAY)).toMatchObject([{ meal: "almuerzo", grams: 150, kcal: 150, status: "ok" }]);
  });

  it("rechaza sin identidad", async () => {
    const db = resetNextMocks({ login: "otro@example.com" });
    const arroz = makeFood(db);
    expect(await addEntryAction(IDLE, form({ fecha: DAY, comida: "almuerzo", foodId: String(arroz.id), grams: "150" }))).toEqual({
      ok: false,
      error: "No autorizado",
    });
    expect(listDay(db, DAY)).toEqual([]);
  });

  it("muestra el error del servicio si el alimento no existe", async () => {
    expect(await addEntryAction(IDLE, form({ fecha: DAY, comida: "almuerzo", foodId: "999", grams: "150" }))).toEqual({
      ok: false,
      error: "Alimento 999 inexistente",
    });
  });

  it("valida los gramos", async () => {
    expect(await addEntryAction(IDLE, form({ fecha: DAY, comida: "almuerzo", foodId: "1", grams: "0" }))).toMatchObject({
      ok: false,
      error: "Los gramos tienen que ser mayores que cero",
      fieldErrors: { grams: "Los gramos tienen que ser mayores que cero" },
    });
  });
});

describe("acciones sobre una entrada", () => {
  it("cambia los gramos y vuelve al día de la entrada", async () => {
    const db = resetNextMocks();
    const arroz = makeFood(db);
    const entry = addEntry(db, { date: "2026-11-09", meal: "cena", foodId: arroz.id, grams: 100 });
    const url = await expectRedirect(() => updateEntryGramsAction(IDLE, form({ id: String(entry.id), grams: "250,5" })));
    expect(url).toBe("/?fecha=2026-11-09");
    expect(getEntry(db, entry.id)).toMatchObject({ grams: 250.5, kcal: 250.5 });
  });

  it("confirma una entrada sin revisar", async () => {
    const db = resetNextMocks();
    const empanada = makeFood(db, { name: "Empanada", source: "llm" });
    const entry = addEntry(db, { date: DAY, meal: "cena", foodId: empanada.id, grams: 120, status: "sin_revisar" });
    await expectRedirect(() => confirmEntryAction(IDLE, form({ id: String(entry.id) })));
    expect(getEntry(db, entry.id)?.status).toBe("ok");
  });

  it("borra la entrada", async () => {
    const db = resetNextMocks();
    const arroz = makeFood(db);
    const entry = addEntry(db, { date: DAY, meal: "cena", foodId: arroz.id, grams: 100 });
    expect(await expectRedirect(() => deleteEntryAction(IDLE, form({ id: String(entry.id) })))).toBe(`/?fecha=${DAY}`);
    expect(getEntry(db, entry.id)).toBeUndefined();
  });

  it("avisa si la entrada ya no existe", async () => {
    expect(await deleteEntryAction(IDLE, form({ id: "999" }))).toEqual({ ok: false, error: "Esa entrada ya no existe" });
  });
});

describe("copyMealAction", () => {
  it("copia la comida del día anterior y vuelve a Hoy", async () => {
    const db = resetNextMocks();
    const avena = makeFood(db, { name: "Avena" });
    addEntry(db, { date: "2026-11-09", meal: "desayuno", foodId: avena.id, grams: 40 });
    expect(await expectRedirect(() => copyMealAction(IDLE, form({ fecha: DAY, comida: "desayuno" })))).toBe(`/?fecha=${DAY}`);
    expect(listDay(db, DAY)).toMatchObject([{ meal: "desayuno", grams: 40 }]);
  });

  it("si no hay nada que copiar, lo dice", async () => {
    expect(await copyMealAction(IDLE, form({ fecha: DAY, comida: "colacion" }))).toEqual({
      ok: false,
      error: "No hay nada en colación de ayer",
    });
  });
});

describe("changeEntryFoodAction", () => {
  it("cambia el alimento con los gramos pedidos y vuelve al día de la entrada", async () => {
    const db = resetNextMocks();
    const arroz = makeFood(db);
    const yogur = makeFood(db, { name: "Yogur", kcal: 60, proteinG: 4, carbsG: 6, fatG: 2.5 });
    const entry = addEntry(db, { date: "2026-11-09", meal: "cena", foodId: arroz.id, grams: 150 });
    const url = await expectRedirect(() =>
      changeEntryFoodAction(IDLE, form({ id: String(entry.id), foodId: String(yogur.id), grams: "200" })),
    );
    expect(url).toBe("/?fecha=2026-11-09");
    expect(getEntry(db, entry.id)).toMatchObject({ foodId: yogur.id, grams: 200, kcal: 120, status: "ok" });
  });

  it("muestra el error si el alimento no existe", async () => {
    const db = resetNextMocks();
    const arroz = makeFood(db);
    const entry = addEntry(db, { date: "2026-11-09", meal: "cena", foodId: arroz.id, grams: 150 });
    expect(await changeEntryFoodAction(IDLE, form({ id: String(entry.id), foodId: "999", grams: "150" }))).toEqual({
      ok: false,
      error: "Alimento 999 inexistente",
    });
  });

  it("en una entrada sin revisar de un texto libre, aprende el nombre que buscó Claude y vuelve al detalle, que lo dice (plan 9, H13)", async () => {
    const db = resetNextMocks();
    const estimado = makeFood(db, { name: "una fruta", source: "llm" });
    const banana = makeFood(db, { name: "Banana" });
    const entry = makeParsedEntry(db, { foodId: estimado.id, texto: "una fruta", nombre: "fruta" });
    const url = await expectRedirect(() =>
      changeEntryFoodAction(IDLE, form({ id: String(entry.id), foodId: String(banana.id), grams: "120" })),
    );
    expect(url).toBe(`/entrada/${entry.id}?aprendido=1`);
    expect(getEntry(db, entry.id)).toMatchObject({ foodId: banana.id, grams: 120, status: "ok" });
    expect(listAliases(db, banana.id)).toEqual(["fruta"]);
  });

  it("si no aprende nada (un plato con guarnición, H13), vuelve a Hoy como siempre", async () => {
    const db = resetNextMocks();
    const estimado = makeFood(db, { name: "Estimado", source: "llm" });
    const milanesa = makeFood(db, { name: "Vacuno, milanesa, napolitana", source: "argenfoods", sourceRef: "Carnes-9" });
    const entry = makeParsedEntry(db, { foodId: estimado.id, date: "2026-11-09", nombre: "milanesa napolitana con papas fritas" });
    const url = await expectRedirect(() =>
      changeEntryFoodAction(IDLE, form({ id: String(entry.id), foodId: String(milanesa.id), grams: "250" })),
    );
    expect(url).toBe("/?fecha=2026-11-09");
    expect(listAliases(db, milanesa.id)).toEqual([]);
  });
});
