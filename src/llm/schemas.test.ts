import { describe, expect, it } from "vitest";
import { chooseJsonSchema, chooseSchema, extractJsonSchema, extractSchema, suggestJsonSchema, suggestSchema, summarySchema } from "@/llm/schemas";

const ITEM = {
  texto: "2 empanadas de carne",
  nombre: "empanada de carne",
  cantidad: 2,
  unidad: "unidad",
  gramos: 240,
  estimacion_100g: { kcal: 280, proteina: 11, carbohidratos: 27, grasa: 14 },
  confianza: "media",
};

describe("extractSchema", () => {
  it("acepta el ejemplo del spec", () => {
    expect(extractSchema.parse({ items: [ITEM] }).items[0].gramos).toBe(240);
  });

  it("acota gramos, valores por 100 g, cantidad de ítems y largo de los textos", () => {
    expect(extractSchema.safeParse({ items: [{ ...ITEM, gramos: 9000 }] }).success).toBe(false);
    expect(extractSchema.safeParse({ items: [{ ...ITEM, estimacion_100g: { ...ITEM.estimacion_100g, kcal: 2000 } }] }).success).toBe(false);
    expect(
      extractSchema.safeParse({ items: [{ ...ITEM, estimacion_100g: { kcal: 400, proteina: 60, carbohidratos: 60, grasa: 10 } }] }).success,
    ).toBe(false);
    expect(extractSchema.safeParse({ items: Array.from({ length: 16 }, () => ITEM) }).success).toBe(false);
    expect(extractSchema.safeParse({ items: [] }).success).toBe(false);
    expect(extractSchema.safeParse({ items: [{ ...ITEM, nombre: "x".repeat(81) }] }).success).toBe(false);
  });

  it("texto, nombre y unidad solo con espacios no valen; con espacios alrededor, se recortan", () => {
    for (const field of ["texto", "nombre", "unidad"] as const) {
      expect(extractSchema.safeParse({ items: [{ ...ITEM, [field]: "   " }] }).success).toBe(false);
    }
    expect(extractSchema.parse({ items: [{ ...ITEM, nombre: "  banana  " }] }).items[0].nombre).toBe("banana");
  });
});

describe("chooseSchema", () => {
  it("food_id puede ser null", () => {
    expect(chooseSchema.parse({ elecciones: [{ item: 0, food_id: null }, { item: 1, food_id: 12 }] }).elecciones).toHaveLength(2);
  });

  it("a lo sumo 15 elecciones, con ítems del 0 al 14", () => {
    expect(chooseSchema.safeParse({ elecciones: [{ item: 14, food_id: null }] }).success).toBe(true);
    expect(chooseSchema.safeParse({ elecciones: [{ item: 15, food_id: null }] }).success).toBe(false);
    expect(chooseSchema.safeParse({ elecciones: Array.from({ length: 16 }, () => ({ item: 0, food_id: null })) }).success).toBe(false);
  });
});

describe("JSON Schema para el prompt de sistema", () => {
  it("se deriva de zod, como objeto, sin propiedades extra (additionalProperties: false)", () => {
    expect(extractJsonSchema).toMatchObject({ type: "object", required: ["items"], additionalProperties: false });
    expect(chooseJsonSchema).toMatchObject({ type: "object", required: ["elecciones"], additionalProperties: false });
    const item = (extractJsonSchema as unknown as { properties: { items: { items: Record<string, unknown> } } }).properties.items.items;
    expect(item).toMatchObject({ type: "object", additionalProperties: false });
    expect(JSON.stringify(extractJsonSchema)).toContain("estimacion_100g");
  });
});

describe("suggestSchema", () => {
  const OPTION = { titulo: "Pollo con arroz", items: [{ food_id: 3, gramos: 150 }] };
  const ok = (opciones: unknown[]) => suggestSchema.safeParse({ opciones }).success;

  it("2 o 3 opciones de 1 a 4 ítems, con gramos de 1 a 1000 y títulos de hasta 60 letras", () => {
    expect(ok([OPTION, OPTION])).toBe(true);
    expect(ok([OPTION, OPTION, OPTION])).toBe(true);
    expect(ok([OPTION])).toBe(false);
    expect(ok([OPTION, OPTION, OPTION, OPTION])).toBe(false);
    expect(ok([OPTION, { ...OPTION, items: Array(5).fill(OPTION.items[0]) }])).toBe(false);
    expect(ok([OPTION, { ...OPTION, items: [] }])).toBe(false);
    expect(ok([OPTION, { ...OPTION, items: [{ food_id: 3, gramos: 1001 }] }])).toBe(false);
    expect(ok([OPTION, { ...OPTION, items: [{ food_id: 3, gramos: 0.5 }] }])).toBe(false);
    expect(ok([OPTION, { ...OPTION, titulo: "x".repeat(61) }])).toBe(false);
  });

  it("no pide totales: los calcula el código", () => {
    expect(suggestJsonSchema).toMatchObject({ type: "object", required: ["opciones"] });
    expect(JSON.stringify(suggestJsonSchema)).not.toMatch(/kcal|total/);
  });
});

describe("summarySchema", () => {
  it("un texto de hasta 700 letras, sin vacíos", () => {
    expect(summarySchema.parse({ texto: "  Buena semana.  " }).texto).toBe("Buena semana.");
    expect(summarySchema.safeParse({ texto: "x".repeat(701) }).success).toBe(false);
    expect(summarySchema.safeParse({ texto: "   " }).success).toBe(false);
  });
});
