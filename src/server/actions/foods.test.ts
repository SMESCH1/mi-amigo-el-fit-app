import { beforeEach, describe, expect, it, vi } from "vitest";
import { addEntry } from "@/diary/entries";
import { addAlias, addServing, createFood, getFood, listAliases, listServings } from "@/foods/repo";
import {
  addAliasAction, addServingAction, createFoodAction, deleteAliasAction, deleteFoodAction, deleteLearnedAliasAction, deleteServingAction,
  updateFoodAction,
} from "@/server/actions/foods";
import { makeFood } from "@/test/factories";
import { expectRedirect, form, refreshMock, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;
const LABEL = { name: "Yogur de la casa", brand: "", kcal: "60", proteinG: "4", carbsG: "6", fatG: "2,5", defaultServingG: "200" };
const ARROZ_UNLU = { name: "Arroz blanco", source: "argenfoods", sourceRef: "A1", kcal: 130, proteinG: 2.5, carbsG: 28, fatG: 0.5 } as const;
const NOT_OWN = { ok: false, error: "Solo se pueden cambiar los alimentos propios" };

const idFrom = (url: string) => Number(url.split("/").pop());

beforeEach(() => {
  resetNextMocks();
});

describe("createFoodAction", () => {
  it("crea un alimento propio y va a su página", async () => {
    const db = resetNextMocks();
    const url = await expectRedirect(() => createFoodAction(IDLE, form(LABEL)));
    expect(url).toBe(`/ajustes/alimentos/${idFrom(url)}`);
    expect(getFood(db, idFrom(url))).toMatchObject({
      name: "Yogur de la casa", brand: null, source: "custom", sourceRef: null,
      kcal: 60, proteinG: 4, carbsG: 6, fatG: 2.5, defaultServingG: 200, verified: true, kcalComputed: false,
    });
  });

  it("nunca toma el origen ni la verificación del formulario", async () => {
    const db = resetNextMocks();
    const url = await expectRedirect(() =>
      createFoodAction(IDLE, form({ ...LABEL, source: "argenfoods", sourceRef: "X1", verified: "false", kcalComputed: "true" })),
    );
    expect(getFood(db, idFrom(url))).toMatchObject({ source: "custom", sourceRef: null, verified: true, kcalComputed: false });
  });

  it("valida que los macros entren en 100 g", async () => {
    const message = "Proteína, carbohidratos y grasa suman más de 100 g";
    expect(await createFoodAction(IDLE, form({ ...LABEL, proteinG: "50", carbsG: "40", fatG: "20" }))).toMatchObject({
      ok: false,
      error: message,
      fieldErrors: { fatG: message },
    });
  });

  it("la marca y la porción son opcionales", async () => {
    const db = resetNextMocks();
    const url = await expectRedirect(() => createFoodAction(IDLE, form({ ...LABEL, brand: "La Serenísima", defaultServingG: "" })));
    expect(getFood(db, idFrom(url))).toMatchObject({ brand: "La Serenísima", defaultServingG: null });
  });
});

describe("updateFoodAction", () => {
  it("edita un alimento propio y refresca", async () => {
    const db = resetNextMocks();
    const yogur = makeFood(db, { name: "Yogur" });
    expect(await updateFoodAction(IDLE, form({ ...LABEL, id: String(yogur.id), kcal: "65" }))).toEqual({ ok: true });
    expect(getFood(db, yogur.id)).toMatchObject({ name: "Yogur de la casa", kcal: 65, defaultServingG: 200 });
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("editar uno estimado por Claude lo deja verificado", async () => {
    const db = resetNextMocks();
    const empanada = createFood(db, { name: "Empanada", source: "llm", kcal: 280, proteinG: 10, carbsG: 25, fatG: 15 });
    expect(getFood(db, empanada.id)?.verified).toBe(false);
    await updateFoodAction(IDLE, form({ ...LABEL, id: String(empanada.id) }));
    expect(getFood(db, empanada.id)).toMatchObject({ verified: true, source: "llm" });
  });

  it("no edita uno de ARGENFOODS", async () => {
    const db = resetNextMocks();
    const arroz = createFood(db, ARROZ_UNLU);
    expect(await updateFoodAction(IDLE, form({ ...LABEL, id: String(arroz.id) }))).toEqual(NOT_OWN);
    expect(getFood(db, arroz.id)?.name).toBe("Arroz blanco");
  });

  it("vaciar la marca y la porción las borra", async () => {
    const db = resetNextMocks();
    const yogur = makeFood(db, { name: "Yogur", brand: "Marca", defaultServingG: 190 });
    await updateFoodAction(IDLE, form({ ...LABEL, id: String(yogur.id), brand: "", defaultServingG: "" }));
    expect(getFood(db, yogur.id)).toMatchObject({ brand: null, defaultServingG: null });
  });
});

describe("deleteFoodAction", () => {
  it("borra uno sin uso y vuelve a la lista", async () => {
    const db = resetNextMocks();
    const yogur = makeFood(db);
    expect(await expectRedirect(() => deleteFoodAction(IDLE, form({ id: String(yogur.id) })))).toBe("/ajustes/alimentos");
    expect(getFood(db, yogur.id)).toBeUndefined();
  });

  it("no borra uno en uso", async () => {
    const db = resetNextMocks();
    const yogur = makeFood(db);
    addEntry(db, { date: "2026-11-10", meal: "cena", foodId: yogur.id, grams: 100 });
    expect(await deleteFoodAction(IDLE, form({ id: String(yogur.id) }))).toEqual({
      ok: false,
      error: "No se puede borrar: está en 1 entrada del diario.",
    });
    expect(getFood(db, yogur.id)).toBeDefined();
  });
});

describe("porciones y otros nombres", () => {
  it("agrega y borra una porción", async () => {
    const db = resetNextMocks();
    const yogur = makeFood(db);
    expect(await addServingAction(IDLE, form({ foodId: String(yogur.id), label: " Pote ", grams: "190" }))).toEqual({ ok: true });
    const [pote] = listServings(db, yogur.id);
    expect(pote).toMatchObject({ label: "Pote", grams: 190 });
    const fields = { foodId: String(yogur.id), servingId: String(pote.id) };
    expect(await deleteServingAction(IDLE, form(fields))).toEqual({ ok: true });
    expect(listServings(db, yogur.id)).toEqual([]);
    expect(await deleteServingAction(IDLE, form(fields))).toEqual({ ok: false, error: "Esa porción ya no existe" });
  });

  it("agrega y borra otro nombre", async () => {
    const db = resetNextMocks();
    const yogur = makeFood(db);
    expect(await addAliasAction(IDLE, form({ foodId: String(yogur.id), alias: "Postre" }))).toEqual({ ok: true });
    expect(listAliases(db, yogur.id)).toEqual(["postre"]);
    expect(await deleteAliasAction(IDLE, form({ foodId: String(yogur.id), alias: "postre" }))).toEqual({ ok: true });
    expect(listAliases(db, yogur.id)).toEqual([]);
    expect(await deleteAliasAction(IDLE, form({ foodId: String(yogur.id), alias: "postre" }))).toEqual({
      ok: false,
      error: "Ese nombre ya no existe",
    });
  });

  it("avisa si el alimento ya tiene ese nombre", async () => {
    const db = resetNextMocks();
    const yogur = makeFood(db);
    expect(await addAliasAction(IDLE, form({ foodId: String(yogur.id), alias: "postre" }))).toEqual({ ok: true });
    expect(await addAliasAction(IDLE, form({ foodId: String(yogur.id), alias: " Postre " }))).toEqual({
      ok: false,
      error: "Ya tiene ese nombre",
    });
    expect(listAliases(db, yogur.id)).toEqual(["postre"]);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("no toca porciones ni nombres de uno de ARGENFOODS", async () => {
    const db = resetNextMocks();
    const arroz = createFood(db, ARROZ_UNLU);
    expect(await addServingAction(IDLE, form({ foodId: String(arroz.id), label: "Taza", grams: "160" }))).toEqual(NOT_OWN);
    expect(await addAliasAction(IDLE, form({ foodId: String(arroz.id), alias: "arrocito" }))).toEqual(NOT_OWN);
    expect(listServings(db, arroz.id)).toEqual([]);
    expect(listAliases(db, arroz.id)).toEqual([]);
  });

  it("tampoco borra el alimento, sus porciones ni sus nombres, aunque el request se arme a mano", async () => {
    const db = resetNextMocks();
    const arroz = createFood(db, ARROZ_UNLU);
    const taza = addServing(db, arroz.id, "Taza", 160);
    addAlias(db, arroz.id, "arrocito");
    expect(await deleteServingAction(IDLE, form({ foodId: String(arroz.id), servingId: String(taza.id) }))).toEqual(NOT_OWN);
    expect(await deleteAliasAction(IDLE, form({ foodId: String(arroz.id), alias: "arrocito" }))).toEqual(NOT_OWN);
    expect(await deleteFoodAction(IDLE, form({ id: String(arroz.id) }))).toEqual(NOT_OWN);
    // Con el id de un alimento propio y la porción o el nombre de otro, no encuentra nada que borrar.
    const yogur = makeFood(db);
    expect(await deleteServingAction(IDLE, form({ foodId: String(yogur.id), servingId: String(taza.id) }))).toEqual({
      ok: false,
      error: "Esa porción ya no existe",
    });
    expect(await deleteAliasAction(IDLE, form({ foodId: String(yogur.id), alias: "arrocito" }))).toEqual({
      ok: false,
      error: "Ese nombre ya no existe",
    });
    expect(getFood(db, arroz.id)).toBeDefined();
    expect(listServings(db, arroz.id)).toHaveLength(1);
    expect(listAliases(db, arroz.id)).toEqual(["arrocito"]);
  });
});

describe("deleteLearnedAliasAction (plan 9, H13)", () => {
  it("borra un nombre aprendido de cualquier alimento, también de ARGENFOODS, y deja el alimento", async () => {
    const db = resetNextMocks();
    const arroz = createFood(db, ARROZ_UNLU);
    addAlias(db, arroz.id, "arrocito");
    addAlias(db, arroz.id, "arroz blanco");
    const fields = { foodId: String(arroz.id), alias: " Arrocito " };
    expect(await deleteLearnedAliasAction(IDLE, form(fields))).toEqual({ ok: true });
    expect(listAliases(db, arroz.id)).toEqual(["arroz blanco"]);
    expect(getFood(db, arroz.id)).toBeDefined();
    expect(refreshMock).toHaveBeenCalledOnce();
    expect(await deleteLearnedAliasAction(IDLE, form(fields))).toEqual({ ok: false, error: "Ese nombre ya no existe" });

    const yogur = makeFood(db);
    addAlias(db, yogur.id, "postre");
    expect(await deleteLearnedAliasAction(IDLE, form({ foodId: String(yogur.id), alias: "postre" }))).toEqual({ ok: true });
    expect(listAliases(db, yogur.id)).toEqual([]);
  });

  it("valida con zod: el id y el nombre, sin caracteres de control", async () => {
    const db = resetNextMocks();
    const arroz = createFood(db, ARROZ_UNLU);
    addAlias(db, arroz.id, "arrocito");
    expect(await deleteLearnedAliasAction(IDLE, form({ foodId: "x", alias: "arrocito" }))).toMatchObject({ ok: false });
    expect(await deleteLearnedAliasAction(IDLE, form({ foodId: String(arroz.id), alias: "" }))).toMatchObject({ ok: false });
    expect(await deleteLearnedAliasAction(IDLE, form({ foodId: String(arroz.id), alias: "arro\u0007cito" }))).toMatchObject({ ok: false });
    expect(listAliases(db, arroz.id)).toEqual(["arrocito"]);
  });
});
