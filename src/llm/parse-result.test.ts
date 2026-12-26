import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { llmJobs } from "@/db/schema";
import { addEntry } from "@/diary/entries";
import { entryReading, parseTextResult } from "@/llm/parse-result";
import { testDb } from "@/test/db";
import { makeFood, makeParsedEntry, makeSuggestion } from "@/test/factories";

describe("parseTextResult", () => {
  it("acepta el resultado de antes del plan 9, sin items, y el nuevo", () => {
    expect(parseTextResult('{"entries":2,"newFoods":1}')).toEqual({ entries: 2, newFoods: 1 });
    const now = { entries: 1, newFoods: 0, items: [{ entryId: 7, texto: "2 bananas", nombre: "banana" }] };
    expect(parseTextResult(JSON.stringify(now))).toEqual(now);
  });

  it("null si falta o no valida", () => {
    expect(parseTextResult(null)).toBeNull();
    expect(parseTextResult("{")).toBeNull();
    expect(parseTextResult('{"entries":1,"newFoods":0,"items":[{"entryId":"7"}]}')).toBeNull();
  });
});

describe("entryReading", () => {
  it("lo que leyó Claude para esa entrada", () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const entry = makeParsedEntry(db, { foodId: banana.id, texto: "2 bananas maduras", nombre: "banana madura" });
    expect(entryReading(db, entry)).toEqual({ texto: "2 bananas maduras", nombre: "banana madura" });
  });

  it("null sin job, con un job de antes del plan 9, de otro tipo o si el job no tiene esa entrada", () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    expect(entryReading(db, addEntry(db, { date: "2026-11-12", meal: "cena", foodId: banana.id, grams: 100 }))).toBeNull();

    const old = makeParsedEntry(db, { foodId: banana.id });
    db.update(llmJobs).set({ resultJson: '{"entries":1,"newFoods":0}' }).where(eq(llmJobs.id, old.llmJobId ?? 0)).run();
    expect(entryReading(db, old)).toBeNull();

    const suggestion = makeSuggestion(db, { date: "2026-11-12", foodId: banana.id });
    expect(entryReading(db, { id: 1, llmJobId: suggestion.id })).toBeNull();

    const other = makeParsedEntry(db, { foodId: banana.id });
    expect(entryReading(db, { id: other.id + 100, llmJobId: other.llmJobId })).toBeNull();
  });
});
