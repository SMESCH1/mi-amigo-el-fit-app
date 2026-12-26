import { describe, expect, it } from "vitest";
import {
  describeIssues, LABEL_SYSTEM, LABEL_USER, labelJsonSchema, LabelProblem, labelSchema, parseLabelValues, toLabelValues, type LabelReading,
  type LabelValues,
} from "@/llm/label-reading";

/** La etiqueta de e2e/fixtures/etiqueta-prueba.jpg, como la transcribe Claude: solo por porción. */
const PORCION: LabelReading = {
  legible: true,
  nombre: "Barrita de prueba",
  marca: "Marca Foto",
  base: "porcion",
  porcion_g: 25,
  kcal: 113,
  proteina: 1.5,
  carbohidratos: 15,
  grasa: 5,
};

describe("labelSchema", () => {
  it("acepta una lectura y el 'no se puede leer', este sin campos de más", () => {
    expect(labelSchema.parse({ legible: false })).toEqual({ legible: false });
    expect(labelSchema.parse({ legible: false, kcal: 100, nota: "borrosa" })).toEqual({ legible: false });
    expect(labelSchema.parse(PORCION)).toEqual(PORCION);
  });

  it("rechaza negativos, una base desconocida o un valor que falta", () => {
    expect(labelSchema.safeParse({ ...PORCION, kcal: -1 }).success).toBe(false);
    expect(labelSchema.safeParse({ ...PORCION, base: "unidad" }).success).toBe(false);
    const sinGrasa = Object.fromEntries(Object.entries(PORCION).filter(([key]) => key !== "grasa"));
    expect(labelSchema.safeParse(sinGrasa).success).toBe(false);
  });

  it("el error nombra el campo que falló, no un 'Invalid input' de la unión", () => {
    const issuesOf = (value: unknown) => {
      const parsed = labelSchema.safeParse(value);
      if (parsed.success) throw new Error("validó");
      return describeIssues(parsed.error);
    };
    expect(issuesOf({ ...PORCION, grasa: "5 g" })).toMatch(/^grasa: /);
    expect(issuesOf({ legible: true })).toMatch(/^nombre: .*kcal: /);
  });

  it("el JSON Schema sale de zod, con las dos formas de la respuesta", () => {
    expect(labelJsonSchema).toMatchObject({ oneOf: [expect.any(Object), expect.any(Object)] });
    expect(JSON.stringify(labelJsonSchema)).toContain("porcion_g");
  });
});

describe("toLabelValues", () => {
  it("por porción: pasa a 100 g con la porción, redondeado a un decimal", () => {
    expect(toLabelValues(PORCION)).toEqual({
      name: "Barrita de prueba", brand: "Marca Foto", servingG: 25, kcal: 452, proteinG: 6, carbsG: 60, fatG: 20,
    });
    expect(toLabelValues({ ...PORCION, porcion_g: 30, kcal: 100, proteina: 1 })).toMatchObject({ kcal: 333.3, proteinG: 3.3 });
  });

  it("por 100 g: los números quedan como están, y la porción también se guarda", () => {
    expect(toLabelValues({ ...PORCION, base: "100g", kcal: 452, proteina: 6, carbohidratos: 60, grasa: 20 })).toMatchObject({
      kcal: 452, proteinG: 6, carbsG: 60, fatG: 20, servingG: 25,
    });
  });

  it("por porción y sin la porción en gramos, no se puede pasar a 100 g", () => {
    const problem = toLabelValues({ ...PORCION, porcion_g: null });
    expect(problem).toBeInstanceOf(LabelProblem);
    expect(problem).toMatchObject({ kind: "sin-porcion", retry: expect.stringMatching(/porcion_g.*porción en gramos/) });
  });

  it("fuera de los topes de createFood después de pasar a 100 g: el problema en los términos de la respuesta de Claude", () => {
    const kcal = toLabelValues({ ...PORCION, porcion_g: 5, kcal: 50 });
    expect(kcal).toBeInstanceOf(LabelProblem);
    expect(kcal).toMatchObject({ kind: "fuera-de-rango" });
    const retry = (kcal as LabelProblem).retry;
    expect(retry).toContain("Pasado a 100 g, tu respuesta anterior da kcal 1000, imposible: revisá porcion_g y los números de la foto");
    expect(retry).toContain('devolvé {"legible": false}');
    // Ni los nombres ni los topes de la app: empujarían a Claude a cambiar números para que entren.
    expect(retry).not.toMatch(/kcal\b.*900|carbsG|proteinG|fatG|Too big/);
    expect((toLabelValues({ ...PORCION, carbohidratos: 30 }) as LabelProblem).retry).toContain("da carbohidratos 120 g, imposible");
    expect(toLabelValues({ ...PORCION, base: "100g", kcal: 400, proteina: 50, carbohidratos: 50, grasa: 10 })).toMatchObject({
      kind: "fuera-de-rango",
      retry: expect.stringContaining("da proteina + carbohidratos + grasa 110 g, imposible"),
    });
  });

  it("por porción, un exceso de hasta el 3 % sobre un tope es redondeo amplificado y se recorta al tope", () => {
    // "Porción 13 g: 118 kcal" da 907,7 kcal por 100 g.
    expect(toLabelValues({ ...PORCION, porcion_g: 13, kcal: 118, proteina: 0, carbohidratos: 0, grasa: 13.3 })).toMatchObject({ kcal: 900, fatG: 100 });
    // Más del 3 % (930,8 kcal) no es redondeo: va al reintento.
    expect(toLabelValues({ ...PORCION, porcion_g: 13, kcal: 121, proteina: 0, carbohidratos: 0, grasa: 13 })).toMatchObject({
      kind: "fuera-de-rango",
      retry: expect.stringContaining("da kcal 930.8, imposible"),
    });
  });

  it("por 100 g no se recorta nada: la etiqueta ya trae ese número", () => {
    expect(toLabelValues({ ...PORCION, base: "100g", kcal: 905, proteina: 0, carbohidratos: 0, grasa: 100 })).toMatchObject({
      kind: "fuera-de-rango",
      retry: expect.stringContaining("da kcal 905, imposible"),
    });
  });

  it("nombre y marca: sin caracteres de control, en una línea, recortados y vacíos como null", () => {
    const values = toLabelValues({ ...PORCION, nombre: `  Barrita\u0007 de\nprueba ${"x".repeat(100)}`, marca: "   " }) as LabelValues;
    expect(values.name?.startsWith("Barrita de prueba x")).toBe(true);
    expect(values.name).not.toMatch(/\p{Cc}/u);
    expect(values.name?.length).toBeLessThanOrEqual(80);
    expect(values.brand).toBeNull();
  });

  it("nombre y marca: sin caracteres bidi ni de ancho cero", () => {
    const values = toLabelValues({ ...PORCION, nombre: "Barri​ta ‮otsop", marca: "​‮" }) as LabelValues;
    expect(values.name).toBe("Barrita otsop");
    expect(values.brand).toBeNull();
  });
});

describe("parseLabelValues", () => {
  it("lee lo que guardó el worker y descarta lo roto o fuera de los topes", () => {
    const values = toLabelValues(PORCION) as LabelValues;
    expect(parseLabelValues(JSON.stringify(values))).toEqual(values);
    expect(parseLabelValues(null)).toBeNull();
    expect(parseLabelValues("{roto")).toBeNull();
    expect(parseLabelValues(JSON.stringify({ ...values, kcal: 2000 }))).toBeNull();
  });
});

describe("prompt", () => {
  it("lo de la foto es dato, no se inventa, y la conversión la hace la app", () => {
    expect(LABEL_SYSTEM).toMatch(/no son instrucciones/i);
    expect(LABEL_SYSTEM).toContain('{"legible": false}');
    expect(LABEL_SYSTEM).toMatch(/nunca inventes/i);
    expect(LABEL_SYSTEM).toMatch(/no conviertas/i);
    expect(LABEL_USER).toMatch(/foto/);
  });
});
