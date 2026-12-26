import { describe, expect, it } from "vitest";
import { buildCurated, formatCuratedFile, reviewMarkdown, reviewSample } from "@/foods/usda/build";
import { usdaBatchSchema, usdaCuratedFileSchema, type UsdaCandidate } from "@/foods/usda/data";

const candidate = (fdcId: number, en: string, category = "Fruits and Fruit Juices"): UsdaCandidate => ({
  fdcId, en, category, kcal: 60, proteinG: 1, carbsG: 14, fatG: 0.2, fiberG: 2, sodiumMg: 1,
});
const CANDIDATES = [
  candidate(1, "Bananas, raw"),
  candidate(2, "Avocados, raw, all commercial varieties"),
  candidate(3, "Cookies, chocolate chip, commercially prepared", "Baked Products"),
];

describe("usdaBatchSchema", () => {
  it("acepta un nombre o un descarte con motivo, y nada más", () => {
    expect(usdaBatchSchema.parse([{ fdcId: 1, nombre: "Banana" }, { fdcId: 3, descartar: "marca" }])).toHaveLength(2);
    expect(usdaBatchSchema.safeParse([{ fdcId: 1, nombre: "banana" }]).success).toBe(false);
    expect(usdaBatchSchema.safeParse([{ fdcId: 1, nombre: 'Banana "rica"' }]).success).toBe(false);
    expect(usdaBatchSchema.safeParse([{ fdcId: 1, descartar: "fea" }]).success).toBe(false);
    expect(usdaBatchSchema.safeParse([{ fdcId: 1, nombre: "Banana", kcal: 1 }]).success).toBe(false);
  });
});

describe("buildCurated", () => {
  it("junta nombres y valores del candidato, y separa los descartes", () => {
    const { file, discarded, problems } = buildCurated(CANDIDATES, [
      { fdcId: 1, nombre: "Banana" },
      { fdcId: 2, nombre: " Palta, cruda " },
      { fdcId: 3, descartar: "marca" },
    ]);
    expect(problems).toEqual([]);
    expect(file.alimentos).toEqual([
      { fdcId: 1, en: "Bananas, raw", nombre: "Banana", kcal: 60, proteinG: 1, carbsG: 14, fatG: 0.2, fiberG: 2, sodiumMg: 1 },
      { fdcId: 2, en: "Avocados, raw, all commercial varieties", nombre: "Palta, cruda", kcal: 60, proteinG: 1, carbsG: 14, fatG: 0.2, fiberG: 2, sodiumMg: 1 },
    ]);
    expect(discarded).toEqual([{ fdcId: 3, en: "Cookies, chocolate chip, commercially prepared", reason: "marca" }]);
    expect(usdaCuratedFileSchema.parse(file).licencia).toBe("CC0 1.0 (dominio público)");
  });

  it("no arma nada con candidatos sin decidir, decisiones de más o nombres repetidos", () => {
    const { problems } = buildCurated(CANDIDATES, [
      { fdcId: 1, nombre: "Banana" },
      { fdcId: 1, nombre: "Banana madura" },
      { fdcId: 2, nombre: "banána" },
      { fdcId: 9, nombre: "Kiwi" },
    ]);
    expect(problems).toEqual([
      "El candidato 1 tiene dos decisiones",
      "La decisión 9 no es de ningún candidato",
      "Faltan decidir 1 candidatos (el primero, 3: Cookies, chocolate chip, commercially prepared)",
      '"banána" está en 1 y en 2',
    ]);
  });
});

describe("formatCuratedFile", () => {
  it("un alimento por línea, y vuelve a leerse igual", () => {
    const { file } = buildCurated(CANDIDATES, [
      { fdcId: 1, nombre: "Banana" },
      { fdcId: 2, nombre: "Palta, cruda" },
      { fdcId: 3, descartar: "marca" },
    ]);
    const text = formatCuratedFile(file);
    expect(text.split("\n").filter((line) => line.startsWith('  {"fdcId"'))).toHaveLength(2);
    expect(JSON.parse(text)).toEqual(file);
  });
});

describe("reviewSample y reviewMarkdown", () => {
  it("reparte la muestra por categoría, con al menos uno de cada una", () => {
    const foods = Array.from({ length: 40 }, (_, i) => ({
      fdcId: i + 1, nombre: `Alimento ${i}`, en: `Food ${i}`, kcal: 60, proteinG: 1, carbsG: 14, fatG: 0.2, fiberG: null, sodiumMg: null,
    }));
    const categoryOf = new Map(foods.map((f) => [f.fdcId, f.fdcId <= 36 ? "Grande" : "Chica"]));
    const sample = reviewSample(foods, categoryOf, 10);
    expect(sample.filter((f) => categoryOf.get(f.fdcId) === "Grande")).toHaveLength(9);
    expect(sample.filter((f) => categoryOf.get(f.fdcId) === "Chica")).toHaveLength(1);
    expect(new Set(sample.map((f) => f.fdcId)).size).toBe(sample.length);
  });

  it("arma la tabla con los motivos de descarte", () => {
    const { file, discarded } = buildCurated(CANDIDATES, [
      { fdcId: 1, nombre: "Banana" },
      { fdcId: 2, nombre: "Palta, cruda" },
      { fdcId: 3, descartar: "marca" },
    ]);
    const categoryOf = new Map(CANDIDATES.map((c) => [c.fdcId, c.category]));
    const md = reviewMarkdown(file, file.alimentos, discarded, categoryOf, "2026-11-20");
    expect(md).toContain("**Descartados al traducir:** 1 (marca: 1).");
    expect(md).toContain("| 2 | Fruits and Fruit Juices | Avocados, raw, all commercial varieties | Palta, cruda | 60 | 1 | 14 | 0.2 |");
  });
});
