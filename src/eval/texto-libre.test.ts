import { describe, expect, it } from "vitest";
import { foods, llmJobs } from "@/db/schema";
import {
  foodMatches, formatCase, formatSummary, parseCases, runCase, scoreCase, snapshotFoods, summarize, type GotItem,
} from "@/eval/texto-libre";
import { FakeProvider } from "@/llm/fake-provider";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

// Sin cuota: el proveedor falso del worker de los E2E. El script con el Claude real nunca corre en los tests.

const banana: GotItem = { name: "Banana, pulpa, fresca", source: "argenfoods", sourceRef: "Frutas-122", grams: 120 };
const empanada: GotItem = { name: "empanada de carne", source: "llm", sourceRef: null, grams: 200 };

describe("parseCases", () => {
  it("un caso por línea; saltea las vacías y las que empiezan con //", () => {
    const content = [
      "// comentario",
      '{"frase": "una banana", "items": [{"alimento": "argenfoods:Frutas-122", "gramos": 120}]}',
      "",
      '{"frase": "2 empanadas", "items": [{"alimento": ["estimado:empanada"], "gramos": 200, "tolerancia": 0.4}], "nota": "x"}',
    ].join("\r\n");
    expect(parseCases(content)).toEqual([
      { frase: "una banana", items: [{ alimento: "argenfoods:Frutas-122", gramos: 120 }] },
      { frase: "2 empanadas", items: [{ alimento: ["estimado:empanada"], gramos: 200, tolerancia: 0.4 }], nota: "x" },
    ]);
  });

  it("dice en qué línea está el error", () => {
    expect(() => parseCases('\n{"frase": "x"')).toThrow("línea 2: no es JSON");
    expect(() => parseCases('{"frase": "x", "items": []}')).toThrow(/línea 1: items/);
  });
});

describe("foodMatches", () => {
  it("por N° de ARGENFOODS, por estimado de Claude o por palabras del nombre", () => {
    expect(foodMatches("argenfoods:Frutas-122", banana)).toBe(true);
    expect(foodMatches("argenfoods:Frutas-1", banana)).toBe(false);
    expect(foodMatches("bananas", banana)).toBe(true);
    expect(foodMatches("estimado", empanada)).toBe(true);
    expect(foodMatches("estimado", banana)).toBe(false);
    expect(foodMatches("estimado:empanadas carne", empanada)).toBe(true);
    expect(foodMatches("estimado:empanada pollo", empanada)).toBe(false);
    expect(foodMatches(["argenfoods:Frutas-1", "estimado:empanada"], empanada)).toBe(true);
  });
});

describe("scoreCase", () => {
  it("empareja sin importar el orden, mira los gramos con la tolerancia y devuelve lo que sobra", () => {
    const extra: GotItem = { name: "Mate", source: "llm", sourceRef: null, grams: 300 };
    const { items, extra: left } = scoreCase(
      [
        { alimento: "estimado", gramos: 200 },
        { alimento: "argenfoods:Frutas-122", gramos: 100, tolerancia: 0.1 },
        { alimento: "pan", gramos: 50 },
      ],
      [empanada, banana, extra],
    );
    expect(items.map((i) => [i.got?.name ?? null, i.foodOk, i.gramsOk])).toEqual([
      ["empanada de carne", true, true],
      ["Banana, pulpa, fresca", true, false],
      [null, false, false],
    ]);
    expect(left).toEqual([extra]);
  });

  it("un 'estimado' sin palabras no se lleva el que otro esperaba por nombre", () => {
    const gaseosa: GotItem = { name: "gaseosa cola", source: "llm", sourceRef: null, grams: 500 };
    const { items } = scoreCase(
      [
        { alimento: "estimado", gramos: 200 },
        { alimento: "estimado:gaseosa", gramos: 500 },
      ],
      [gaseosa, empanada],
    );
    expect(items.map((i) => i.got?.name)).toEqual(["empanada de carne", "gaseosa cola"]);
  });
});

describe("runCase", () => {
  it("corre el pipeline real sobre una copia en memoria, sin tocar la base de origen", async () => {
    const source = testDb();
    makeFood(source, { name: "Banana" });
    const snapshot = snapshotFoods(source);
    const outcome = await runCase(
      snapshot,
      { frase: "2 bananas y un mate", items: [{ alimento: "banana", gramos: 100 }, { alimento: "estimado:mate", gramos: 100 }] },
      new FakeProvider(),
    );
    expect(outcome).toMatchObject({ error: null, calls: 2, newFoods: 1, extra: [] });
    expect(outcome.items.map((i) => [i.foodOk, i.gramsOk])).toEqual([
      [true, true],
      [true, true],
    ]);
    expect(source.select().from(foods).all()).toHaveLength(1);
    expect(source.select().from(llmJobs).all()).toEqual([]);
  });

  it("cada caso empieza con la misma base: lo que estimó uno no es candidato del siguiente", async () => {
    const snapshot = snapshotFoods(testDb());
    const mate = { frase: "un mate", items: [{ alimento: "estimado:mate", gramos: 100 }] };
    expect((await runCase(snapshot, mate, new FakeProvider())).newFoods).toBe(1);
    expect((await runCase(snapshot, mate, new FakeProvider())).newFoods).toBe(1);
  });

  it("un error del pipeline queda en el caso, sin cortar la corrida", async () => {
    const outcome = await runCase(snapshotFoods(testDb()), { frase: "fallar", items: [{ alimento: "banana", gramos: 100 }] }, new FakeProvider());
    expect(outcome.error).toBe("InvalidLlmResponseError: La respuesta del modelo no validó dos veces");
    expect(outcome.calls).toBe(2);
    expect(outcome.items[0]).toMatchObject({ foodOk: false, gramsOk: false });
  });
});

describe("summarize, formatCase y formatSummary", () => {
  it("cuenta y escribe el acierto", async () => {
    const snapshot = snapshotFoods(testDb());
    const good = await runCase(snapshot, { frase: "un mate", items: [{ alimento: "estimado:mate", gramos: 100 }] }, new FakeProvider());
    const bad = await runCase(snapshot, { frase: "un mate", items: [{ alimento: "estimado:mate", gramos: 250 }] }, new FakeProvider());
    const summary = summarize([good, bad]);
    expect(summary).toEqual({ cases: 2, perfect: 1, items: 2, foodOk: 2, gramsOk: 1, extra: 0, errors: 0, newFoods: 2, calls: 4 });
    expect(formatCase(1, good)).toEqual(['ok  1. "un mate" (2 llamada(s))']);
    expect(formatCase(2, bad)).toEqual(['MAL 2. "un mate" (2 llamada(s))', "      esperaba estimado:mate 250 g ±25 %; salió mate (llm) 100 g"]);
    expect(formatSummary(summary)).toContain("Frases perfectas: 1 de 2 (50 %)");
    expect(formatSummary(summary)).toContain("Gramos dentro de la tolerancia: 1 de 2 alimentos correctos (50 %)");
  });
});
