import { describe, expect, it } from "vitest";
import { parseArgenfoodsRows } from "@/foods/argenfoods/parse";
import { CEREALES_ROWS, GRASAS_ROWS, LECHE_CODES, LECHE_ROWS, lecheSheet } from "@/foods/argenfoods/test-fixtures";

function byRef(ref: string) {
  const food = parseArgenfoodsRows(LECHE_ROWS, "Leche").foods.find((f) => f.sourceRef === ref);
  if (!food) throw new Error(`No se parseó ${ref}`);
  return food;
}

describe("parseArgenfoodsRows", () => {
  it("lee los valores por código INFOODS e ignora filas de subgrupo", () => {
    const result = parseArgenfoodsRows(LECHE_ROWS, "Leche");
    expect(result.foods.map((f) => f.sourceRef)).toEqual([
      "Leche-101", "Leche-102", "Leche-104", "Leche-105", "Leche-106", "Leche-107",
    ]);
  });

  it("deduce el único macro faltante a partir de las kcal", () => {
    expect(byRef("Leche-101")).toEqual({
      sourceRef: "Leche-101",
      name: "Leche fluida entera",
      kcal: 65,
      proteinG: 3,
      carbsG: 6.5,
      fatG: 3,
      fiberG: null,
      sodiumMg: 50,
      kcalComputed: false,
      imputed: ["carbsG"],
      zeroed: [],
    });
  });

  it("resta la fibra de los carbohidratos totales", () => {
    expect(byRef("Leche-102")).toMatchObject({ carbsG: 43, fiberG: 7, imputed: [] });
  });

  it("calcula las kcal si faltan y hay proteína", () => {
    expect(byRef("Leche-104")).toMatchObject({ kcal: 59, kcalComputed: true, imputed: [] });
  });

  it("pone en 0 los macros cuando faltan dos o más", () => {
    expect(byRef("Leche-105")).toMatchObject({ kcal: 900, proteinG: 0, carbsG: 0, fatG: 100, imputed: [] });
  });

  it("informa los macros puestos en 0", () => {
    expect(byRef("Leche-105").zeroed).toEqual(["proteinG", "carbsG"]);
  });

  it("agrega la especie al nombre y deduce carbohidratos sin CHOCDF", () => {
    expect(byRef("Leche-106")).toMatchObject({ name: "Avena (Avena sativa)", carbsG: 66.5, imputed: ["carbsG"] });
  });

  it("no deja un macro deducido en negativo", () => {
    expect(byRef("Leche-107")).toMatchObject({ fatG: 0, imputed: ["fatG"] });
  });

  it("descarta las filas sin kcal ni proteína", () => {
    expect(parseArgenfoodsRows(LECHE_ROWS, "Leche").skipped).toEqual([
      { sourceRef: "Leche-103", name: "Carne con solo grasa", reason: "sin kcal ni proteína" },
    ]);
  });

  it("prefiere los carbohidratos disponibles", () => {
    expect(parseArgenfoodsRows(CEREALES_ROWS, "Cereales").foods[0]).toMatchObject({
      sourceRef: "Cereales-1",
      carbsG: 76,
      fiberG: 2,
    });
  });

  it("acepta grupos sin columnas de proteína ni carbohidratos", () => {
    expect(parseArgenfoodsRows(GRASAS_ROWS, "Grasas").foods[0]).toMatchObject({
      sourceRef: "Grasas-148",
      kcal: 900,
      proteinG: 0,
      carbsG: 0,
      fatG: 100,
    });
  });

  it("falla ruidosamente si la planilla no tiene la forma esperada", () => {
    expect(() => parseArgenfoodsRows([["algo"], ["otra cosa"]], "Leche")).toThrow(
      "ARGENFOODS Leche: no encontré la fila de códigos INFOODS",
    );
    expect(() => parseArgenfoodsRows([["sin kcal"], LECHE_CODES], "Leche")).toThrow(
      "ARGENFOODS Leche: no encontré la columna de kcal",
    );
  });

  it("deduce la grasa en una planilla sin columnas de proteína ni carbohidratos", () => {
    const food = parseArgenfoodsRows(GRASAS_ROWS, "Grasas").foods.find((f) => f.sourceRef === "Grasas-149");
    expect(food).toMatchObject({ fatG: 100, proteinG: 0, carbsG: 0, imputed: ["fatG"], zeroed: [] });
  });

  it("acepta números como texto, con coma o punto, y N° como texto", () => {
    const sheet = lecheSheet(
      [1, "Queso", "", null, "1200", "290,0", null, "20", "23,5", "0.5", null, null],
      ["7", "Ricota", "", null, null, 150, null, 12, 10, 3, null, null],
    );
    const { foods } = parseArgenfoodsRows(sheet, "Leche");
    expect(foods[0]).toMatchObject({ kcal: 290, proteinG: 20, fatG: 23.5, carbsG: 0.5 });
    expect(foods[1].sourceRef).toBe("Leche-7");
  });

  it("limita el macro deducido a lo que queda de los 100 g", () => {
    const sheet = lecheSheet([1, "Dato raro", "", null, null, 900, null, 20, "...", 0, null, null]);
    expect(parseArgenfoodsRows(sheet, "Leche").foods[0]).toMatchObject({ fatG: 80, imputed: ["fatG"] });
  });

  it("descarta los N° duplicados", () => {
    const sheet = lecheSheet(
      [1, "A", "", null, null, 100, null, 5, 5, 5, null, null],
      [1, "B", "", null, null, 100, null, 5, 5, 5, null, null],
    );
    const result = parseArgenfoodsRows(sheet, "Leche");
    expect(result.foods).toHaveLength(1);
    expect(result.skipped).toEqual([{ sourceRef: "Leche-1", name: "B", reason: "N° duplicado" }]);
  });

  it("trata un valor negativo como faltante", () => {
    const sheet = lecheSheet([1, "Neg", "", null, null, 100, null, -5, 5, 15, null, null]);
    expect(parseArgenfoodsRows(sheet, "Leche").foods[0]).toMatchObject({ proteinG: 0, imputed: ["proteinG"] });
  });
});
