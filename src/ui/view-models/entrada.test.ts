import { describe, expect, it } from "vitest";
import { addEntry } from "@/diary/entries";
import { addServing, deleteAlias, verifyFood } from "@/foods/repo";
import { changeEntryFoodLearning } from "@/llm/corrections";
import { testDb } from "@/test/db";
import { makeFood, makeParsedEntry } from "@/test/factories";
import { entrySource, getEntradaView, getLearnedNotice, getReplaceTarget } from "@/ui/view-models/entrada";

describe("getEntradaView", () => {
  it("trae la entrada con el nombre del alimento, sus valores por 100 g, sus porciones y de dónde sale", () => {
    const db = testDb();
    const empanada = makeFood(db, { name: "Empanada de carne", source: "llm", kcal: 280, proteinG: 11, carbsG: 27, fatG: 14 });
    addServing(db, empanada.id, "1 unidad", 120);
    const entry = addEntry(db, { date: "2026-11-10", meal: "cena", foodId: empanada.id, grams: 240, status: "sin_revisar" });
    expect(getEntradaView(db, entry.id)).toEqual({
      id: entry.id,
      date: "2026-11-10",
      meal: "cena",
      foodName: "Empanada de carne",
      grams: 240,
      status: "sin_revisar",
      per100g: { kcal: 280, proteinG: 11, carbsG: 27, fatG: 14 },
      servings: [{ label: "1 unidad", grams: 120 }],
      source: "Estimado por Claude, sin confirmar",
      fromText: null,
    });
  });

  it("si salió de un texto libre, el pedazo del texto (plan 9)", () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const entry = makeParsedEntry(db, { foodId: banana.id, texto: "2 bananas", nombre: "banana" });
    expect(getEntradaView(db, entry.id)).toMatchObject({ source: "Un alimento tuyo", fromText: "2 bananas" });
  });

  it("devuelve null si la entrada no existe", () => {
    expect(getEntradaView(testDb(), 999)).toBeNull();
  });
});

describe("entrySource", () => {
  it("la fuente y, en una estimación, si ya está confirmada", () => {
    const db = testDb();
    expect(entrySource({ source: "argenfoods", verified: true })).toBe("ARGENFOODS, la tabla de la UNLu");
    expect(entrySource({ source: "off", verified: true })).toBe("Open Food Facts, por el código de barras");
    expect(entrySource({ source: "custom", verified: true })).toBe("Un alimento tuyo");
    const llm = makeFood(db, { name: "Milanesa", source: "llm" });
    expect(entrySource(llm)).toBe("Estimado por Claude, sin confirmar");
    expect(entrySource(verifyFood(db, llm.id))).toBe("Estimado por Claude, confirmado por vos");
  });
});

describe("getReplaceTarget", () => {
  it("la entrada que se va a reemplazar", () => {
    const db = testDb();
    const arroz = makeFood(db);
    const entry = addEntry(db, { date: "2026-11-09", meal: "cena", foodId: arroz.id, grams: 150 });
    expect(getReplaceTarget(db, entry.id)).toEqual({ id: entry.id, date: "2026-11-09", meal: "cena", grams: 150, foodName: "Arroz hervido" });
  });

  it("null si no existe", () => {
    expect(getReplaceTarget(testDb(), 999)).toBeNull();
  });
});

describe("getLearnedNotice (plan 9, H13)", () => {
  it("el nombre aprendido con el alimento elegido, y si todavía lo tiene", () => {
    const db = testDb();
    const estimado = makeFood(db, { name: "fruta", source: "llm" });
    const durazno = makeFood(db, { name: "Durazno, pulpa, fresco", source: "argenfoods", sourceRef: "Frutas-7" });
    const entry = makeParsedEntry(db, { foodId: estimado.id, texto: "una fruta", nombre: "fruta" });
    changeEntryFoodLearning(db, entry.id, durazno.id);
    expect(getLearnedNotice(db, entry.id)).toEqual({ foodId: durazno.id, foodName: "Durazno, pulpa, fresco", alias: "fruta", active: true });
    deleteAlias(db, durazno.id, "fruta");
    expect(getLearnedNotice(db, entry.id)).toMatchObject({ active: false });
    expect(getLearnedNotice(db, 999)).toBeNull();
  });
});
