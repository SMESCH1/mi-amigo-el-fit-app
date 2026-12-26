import { describe, expect, it } from "vitest";
import { isPortionWord, normalizeShortcutText, parseYesterday, readings, servingWord } from "@/llm/shortcut-text";

describe("normalizeShortcutText", () => {
  it("minúsculas, sin tildes ni signos; los decimales quedan", () => {
    expect(normalizeShortcutText("  Lo mismo que AYER!! ")).toBe("lo mismo que ayer");
    expect(normalizeShortcutText("1,5 tazas de café.")).toBe("1,5 tazas de cafe");
    expect(normalizeShortcutText("Arroz (150 g)")).toBe("arroz 150 g");
  });
});

describe("parseYesterday", () => {
  it("sin la comida: la misma en la que se escribe", () => {
    for (const text of ["lo mismo que ayer", "Lo mismo de ayer.", "igual que ayer", "lo de ayer", "lo mismo ayer"]) {
      expect(parseYesterday(text), text).toBe("misma");
    }
  });

  it("con la comida, antes o después", () => {
    expect(parseYesterday("lo mismo que ayer en la cena")).toBe("cena");
    expect(parseYesterday("lo mismo que ayer a la noche")).toBe("cena");
    expect(parseYesterday("igual que ayer al mediodía")).toBe("almuerzo");
    expect(parseYesterday("lo mismo que el almuerzo de ayer")).toBe("almuerzo");
    expect(parseYesterday("lo mismo que en el desayuno de ayer")).toBe("desayuno");
    expect(parseYesterday("la merienda de ayer")).toBe("merienda");
    expect(parseYesterday("lo de la colación de ayer")).toBe("colacion");
    expect(parseYesterday("lo mismo que anoche")).toBe("cena");
  });

  it("solo con el texto entero: si suma algo más, no es el atajo", () => {
    expect(parseYesterday("lo mismo que ayer y una coca")).toBeNull();
    expect(parseYesterday("ayer comí lo mismo")).toBeNull();
    expect(parseYesterday("lo mismo")).toBeNull();
    expect(parseYesterday("2 empanadas")).toBeNull();
  });
});

describe("readings", () => {
  it("el texto entero es siempre la primera lectura, como una porción", () => {
    expect(readings("Yogur con granola")).toEqual([{ name: "yogur con granola", amount: { kind: "porcion", count: 1 } }]);
    expect(readings(" ¡! ")).toEqual([]);
  });

  it("gramos antes o después del nombre; ml cuenta como g", () => {
    expect(readings("200 g de arroz")[1]).toEqual({ name: "arroz", amount: { kind: "gramos", grams: 200 } });
    expect(readings("200g arroz")[1]).toEqual({ name: "arroz", amount: { kind: "gramos", grams: 200 } });
    expect(readings("150 gramos de arroz con pollo")[1]).toEqual({ name: "arroz con pollo", amount: { kind: "gramos", grams: 150 } });
    expect(readings("arroz blanco 150 g")[1]).toEqual({ name: "arroz blanco", amount: { kind: "gramos", grams: 150 } });
    expect(readings("250 ml de leche")[1]).toEqual({ name: "leche", amount: { kind: "gramos", grams: 250 } });
    expect(readings("1.500 g de sandía")[1]).toEqual({ name: "sandia", amount: { kind: "gramos", grams: 1500 } });
  });

  it("una medida o una cantidad sola, con números o palabras", () => {
    expect(readings("2 tazas de leche")).toContainEqual({ name: "leche", amount: { kind: "medida", count: 2, unit: "tazas" } });
    expect(readings("una porción de tarta")).toContainEqual({ name: "tarta", amount: { kind: "medida", count: 1, unit: "porcion" } });
    expect(readings("2 tostadas con queso")).toContainEqual({ name: "tostadas con queso", amount: { kind: "porcion", count: 2 } });
    expect(readings("media milanesa")).toContainEqual({ name: "milanesa", amount: { kind: "porcion", count: 0.5 } });
    expect(readings("1,5 vasos de jugo")).toContainEqual({ name: "jugo", amount: { kind: "medida", count: 1.5, unit: "vasos" } });
  });

  it("descarta cantidades fuera de rango: más de 5000 g o más de 20 porciones", () => {
    expect(readings("6000 g de arroz").map((r) => r.amount.kind)).toEqual(["porcion"]);
    expect(readings("200 g de arroz").filter((r) => r.amount.kind !== "gramos")).toEqual([
      { name: "200 g de arroz", amount: { kind: "porcion", count: 1 } },
    ]);
    expect(readings("30 empanadas")).toEqual([{ name: "30 empanadas", amount: { kind: "porcion", count: 1 } }]);
  });
});

describe("servingWord e isPortionWord", () => {
  it("la palabra de la porción, sin la cantidad", () => {
    expect(servingWord("1 taza")).toBe("taza");
    expect(servingWord("Pote")).toBe("pote");
    expect(servingWord("una feta")).toBe("feta");
  });

  it("porción y unidad, en singular o plural", () => {
    expect(isPortionWord("porcion")).toBe(true);
    expect(isPortionWord("porciones")).toBe(true);
    expect(isPortionWord("unidades")).toBe(true);
    expect(isPortionWord("taza")).toBe(false);
  });
});
