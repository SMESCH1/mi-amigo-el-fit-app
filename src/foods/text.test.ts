import { describe, expect, it } from "vitest";
import { foldText, sameName, sameShortcutName, sameWord, textWords, wordVariants } from "@/foods/text";

describe("wordVariants", () => {
  it("singulares y el otro género, como en la búsqueda", () => {
    expect(wordVariants("fritas")).toEqual(["fritas", "frita", "frito"]);
    expect(wordVariants("panes")).toEqual(["panes", "pan", "pane"]);
    expect(wordVariants("nueces")).toEqual(["nueces", "nuez", "nuec", "nuece"]);
    expect(wordVariants("res")).toEqual(["res"]);
  });
});

describe("foldText y textWords", () => {
  it("sin tildes ni mayúsculas, la ñ como n, y sin signos", () => {
    expect(foldText("Ñoquis con MANÍ")).toBe("noquis con mani");
    expect(textWords("Arroz, grano, blanco (pulido)!")).toEqual(["arroz", "grano", "blanco", "pulido"]);
    expect(textWords(" ,; ")).toEqual([]);
  });
});

describe("sameWord y sameName", () => {
  it("la misma palabra salvo plural y género", () => {
    expect(sameWord("fritas", "frito")).toBe(true);
    expect(sameWord("alfajores", "alfajor")).toBe(true);
    expect(sameWord("postres", "postre")).toBe(true);
    expect(sameWord("mate", "mata")).toBe(false);
  });

  it("el mismo nombre: mismas palabras, en orden, sin importar tildes ni signos", () => {
    expect(sameName("Tostadas con queso", "tostada con queso")).toBe(true);
    expect(sameName("Café con leche", "cafe con leche.")).toBe(true);
    expect(sameName("Milanesa de pollo", "Pollo, milanesa")).toBe(false);
    expect(sameName("café con leche", "café con leche y azúcar")).toBe(false);
    expect(sameName("", "")).toBe(false);
  });
});

describe("sameShortcutName (H14)", () => {
  it("como sameName salvo el género: el plural vale, el cambio de o por a no", () => {
    expect(sameShortcutName("Tostadas con queso", "tostada con queso")).toBe(true);
    expect(sameShortcutName("Alfajores", "alfajor")).toBe(true);
    expect(sameShortcutName("Panes", "pan")).toBe(true);
    expect(sameShortcutName("Nueces", "nuez")).toBe(true);
    expect(sameShortcutName("Café con leche", "cafe con leche.")).toBe(true);
    expect(sameShortcutName("Coco", "coca")).toBe(false);
    expect(sameShortcutName("Frutos secos", "frutas secas")).toBe(false);
    expect(sameShortcutName("Pollo frito", "pollo frita")).toBe(false);
    expect(sameShortcutName("", "")).toBe(false);
  });
});
