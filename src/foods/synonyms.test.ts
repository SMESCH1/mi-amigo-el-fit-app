import { describe, expect, it } from "vitest";
import { SYNONYM_GROUPS, SYNONYM_WORDS, synonymAt, synonymsOfWord, termForms } from "@/foods/synonyms";
import { STOPWORDS, textWords } from "@/foods/text";

describe("SYNONYM_GROUPS", () => {
  it("una palabra suelta está en un solo grupo, y cada grupo tiene al menos dos términos", () => {
    const seen = new Map<string, number>();
    SYNONYM_GROUPS.forEach((group, index) => {
      expect(group.length, group.join(", ")).toBeGreaterThanOrEqual(2);
      for (const term of group) {
        const words = textWords(term).filter((w) => !STOPWORDS.has(w));
        if (words.length !== 1) continue;
        expect(seen.get(words[0]), `"${words[0]}" está en dos grupos`).toBeUndefined();
        seen.set(words[0], index);
      }
    });
  });
});

describe("termForms", () => {
  it("las que terminan en o aceptan la a; las otras, solo ellas", () => {
    expect(termForms("hervido")).toEqual(["hervido", "hervida"]);
    expect(termForms("coca")).toEqual(["coca"]);
    expect(termForms("res")).toEqual(["res"]);
  });
});

describe("synonymAt", () => {
  it("encuentra el grupo en plural, en femenino y sin tildes", () => {
    expect(synonymAt(["cocidas"], 0)?.alternatives).toEqual([[["cocido", "cocida"]], [["hervido", "hervida"]]]);
    expect(synonymAt(["maices"], 0)?.alternatives).toContainEqual([["maiz"]]);
    expect(synonymAt(["melocoton"], 0)?.alternatives).toContainEqual([["durazno", "durazna"]]);
  });

  it("no cambia una palabra de la tabla terminada en a por la o: coco no es coca", () => {
    expect(synonymAt(["coco"], 0)).toBeNull();
    expect(synonymAt(["coca"], 0)?.alternatives).toContainEqual([["gaseosa"]]);
  });

  it("prefiere el término más largo: judías verdes es chaucha, no poroto", () => {
    const match = synonymAt(["judias", "verdes"], 0);
    expect(match?.length).toBe(2);
    expect(match?.alternatives).toContainEqual([["chaucha"]]);
    expect(synonymAt(["judias", "blancas"], 0)?.alternatives).toContainEqual([["poroto", "porota"]]);
  });

  it("un término de varias palabras pide todas, sin las vacías", () => {
    expect(synonymAt(["crema", "leche"], 0)).toMatchObject({ length: 2 });
    expect(synonymAt(["nata"], 0)?.alternatives).toContainEqual([["crema"], ["leche"]]);
    expect(synonymAt(["crema", "batida"], 0)).toBeNull();
  });

  it("licuado no tiene sinónimos: batido también es batida, como la manteca (H24)", () => {
    expect(synonymAt(["licuado"], 0)).toBeNull();
    expect(synonymAt(["batido"], 0)).toBeNull();
  });

  it("mira desde la posición que se le pide", () => {
    expect(synonymAt(["arroz", "hervido"], 0)).toBeNull();
    expect(synonymAt(["arroz", "hervido"], 1)?.length).toBe(1);
  });
});

describe("SYNONYM_WORDS y synonymsOfWord", () => {
  it("lista las palabras sueltas sin tildes, y da el grupo de cada una", () => {
    expect(SYNONYM_WORDS).toContain("aguacate");
    expect(SYNONYM_WORDS).toContain("platano");
    expect(SYNONYM_WORDS).not.toContain("bebida");
    expect(synonymsOfWord("aguacate")).toEqual([[["palta"]], [["aguacate"]]]);
    expect(synonymsOfWord("arroz")).toBeNull();
  });
});
