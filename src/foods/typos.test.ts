import { describe, expect, it } from "vitest";
import { closestTerms, editDistance, isTransposition, maxTypos } from "@/foods/typos";

describe("editDistance", () => {
  it("cuenta letras de más, de menos, cambiadas e invertidas", () => {
    expect(editDistance("bannana", "banana", 2)).toBe(1);
    expect(editDistance("lehce", "leche", 2)).toBe(1);
    expect(editDistance("polo", "pollo", 2)).toBe(1);
    expect(editDistance("zanahroia", "zanahoria", 2)).toBe(1);
    expect(editDistance("milaneza", "milanesa", 2)).toBe(1);
    expect(editDistance("manzana", "manzana", 2)).toBe(0);
    expect(editDistance("brocoli", "broccoli", 2)).toBe(1);
  });

  it("corta apenas pasa el máximo", () => {
    expect(editDistance("banana", "manzana", 1)).toBe(2);
    expect(editDistance("pan", "panceta", 2)).toBe(3);
    expect(editDistance("abc", "xyz", 2)).toBe(3);
  });
});

describe("isTransposition", () => {
  it("dos letras vecinas invertidas y nada más", () => {
    expect(isTransposition("lehce", "leche")).toBe(true);
    expect(isTransposition("aplta", "palta")).toBe(true);
    expect(isTransposition("leche", "leche")).toBe(false);
    expect(isTransposition("mate", "pate")).toBe(false);
    expect(isTransposition("lhece", "leche")).toBe(false);
    expect(isTransposition("leche", "lechee")).toBe(false);
  });
});

describe("maxTypos", () => {
  it("nada con menos de 4 letras, 1 hasta 7 y 2 desde 8", () => {
    expect(maxTypos("pan")).toBe(0);
    expect(maxTypos("polo")).toBe(1);
    expect(maxTypos("bannana")).toBe(1);
    expect(maxTypos("zanahroia")).toBe(2);
  });
});

describe("closestTerms", () => {
  const vocab = [
    { term: "banana", docs: 3 },
    { term: "manzana", docs: 4 },
    { term: "pollo", docs: 12 },
    { term: "polvo", docs: 1 },
    { term: "pelo", docs: 1 },
    { term: "leche", docs: 20 },
    { term: "lechuga", docs: 2 },
  ];

  it("devuelve las más cercanas, de las más frecuentes a las menos", () => {
    expect(closestTerms("bannana", vocab)).toEqual(["banana"]);
    expect(closestTerms("lehce", vocab)).toEqual(["leche"]);
    // Las tres están a 1: primero la más frecuente y, a igual frecuencia, en orden alfabético.
    expect(closestTerms("polo", vocab)).toEqual(["pollo", "pelo", "polvo"]);
    // leche está a 1 entera; lechuga, por su principio ("lechu").
    expect(closestTerms("lechw", vocab)).toEqual(["leche", "lechuga"]);
  });

  it("compara el principio de una palabra más larga, para lo que se está escribiendo", () => {
    expect(closestTerms("manzsn", vocab)).toEqual(["manzana"]);
    // Con 4 letras no se compara el principio: "lecg" está a 2 de "leche".
    expect(closestTerms("lecg", vocab)).toEqual([]);
  });

  it("nada si está lejos, si es corta o si la palabra ya está", () => {
    expect(closestTerms("yerba", vocab)).toEqual([]);
    expect(closestTerms("pyn", vocab)).toEqual([]);
    expect(closestTerms("leche", vocab)).toEqual([]);
  });

  it("con 4 o 5 letras, solo si coincide la primera letra o si invirtió dos vecinas (H21)", () => {
    const words = [
      { term: "pate", docs: 9 },
      { term: "mote", docs: 1 },
      { term: "vaina", docs: 5 },
      { term: "palta", docs: 2 },
      { term: "acelga", docs: 3 },
    ];
    // "mate": "pate" está a 1 pero cambia la primera letra; "mote", no.
    expect(closestTerms("mate", words)).toEqual(["mote"]);
    expect(closestTerms("faina", words)).toEqual([]);
    // Las transposiciones valen aunque toquen la primera letra.
    expect(closestTerms("aplta", words)).toEqual(["palta"]);
    // Desde 6 letras, la primera letra puede cambiar: "ecelga" → "acelga".
    expect(closestTerms("ecelga", words)).toEqual(["acelga"]);
  });

  it("respeta el límite y no repite", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ term: `pera${i}`, docs: i }));
    expect(closestTerms("peraa", [...many, { term: "pera1", docs: 0 }], 3)).toEqual(["pera7", "pera6", "pera5"]);
  });
});
