import { describe, expect, it } from "vitest";
import { parseCsv, readSrLegacy, USDA_NUTRIENT_IDS } from "@/foods/usda/sr-legacy";

// Filas con el formato del CSV del SR Legacy 2018-04 (comillas en todos los campos). Valores de ejemplo, redondos.
const FOOD = `"fdc_id","data_type","description","food_category_id","publication_date"
"900001","sr_legacy_food","Bananas, raw","9","2019-04-01"
"900002","sr_legacy_food","Beans, ""snap"", green, raw","11","2019-04-01"
"900003","sr_legacy_food","Water, tap","14","2019-04-01"
`;
const CATEGORY = `"id","code","description"
"9","0900","Fruits and Fruit Juices"
"11","1100","Vegetables and Vegetable Products"
"14","1400","Beverages"
`;
const n = (fdcId: string, nutrientId: number, amount: string) => `"1","${fdcId}","${nutrientId}","${amount}","","","","","","",""`;
const NUTRIENT = [
  `"id","fdc_id","nutrient_id","amount","data_points","derivation_id","min","max","median","footnote","min_year_acquired"`,
  n("900001", USDA_NUTRIENT_IDS.kcal, "89"),
  n("900001", USDA_NUTRIENT_IDS.proteinG, "1.09"),
  n("900001", USDA_NUTRIENT_IDS.fatG, "0.33"),
  n("900001", USDA_NUTRIENT_IDS.carbsByDifferenceG, "22.84"),
  n("900001", USDA_NUTRIENT_IDS.fiberG, "2.6"),
  n("900001", USDA_NUTRIENT_IDS.sodiumMg, "1"),
  n("900002", USDA_NUTRIENT_IDS.kcal, "31"),
  n("900002", USDA_NUTRIENT_IDS.proteinG, "1.83"),
  n("900002", USDA_NUTRIENT_IDS.fatG, "0.22"),
  n("900002", USDA_NUTRIENT_IDS.carbsByDifferenceG, "1.5"),
  n("900002", USDA_NUTRIENT_IDS.fiberG, "2.7"),
  n("900003", USDA_NUTRIENT_IDS.kcal, "0"),
  n("900003", USDA_NUTRIENT_IDS.proteinG, "0"),
  n("900003", 1051, "99.9"),
  "",
].join("\n");

describe("parseCsv", () => {
  it("respeta comillas dobladas, comas y saltos de línea dentro de un campo", () => {
    expect(parseCsv('"a","b ""c"", d"\r\n"e\nf",""\n')).toEqual([["a", 'b "c", d'], ["e\nf", ""]]);
  });
});

describe("readSrLegacy", () => {
  it("toma kcal, macros, fibra y sodio por 100 g, con los carbohidratos sin la fibra", () => {
    const { foods, skipped } = readSrLegacy({ food: FOOD, foodCategory: CATEGORY, foodNutrient: NUTRIENT });
    expect(foods).toEqual([
      {
        fdcId: 900001, en: "Bananas, raw", category: "Fruits and Fruit Juices",
        kcal: 89, proteinG: 1.1, carbsG: 20.2, fatG: 0.3, fiberG: 2.6, sodiumMg: 1,
      },
      {
        // Más fibra que carbohidratos por diferencia: quedan en 0, no negativos.
        fdcId: 900002, en: 'Beans, "snap", green, raw', category: "Vegetables and Vegetable Products",
        kcal: 31, proteinG: 1.8, carbsG: 0, fatG: 0.2, fiberG: 2.7, sodiumMg: null,
      },
    ]);
    // Sin grasa ni carbohidratos no se puede usar.
    expect(skipped).toEqual([{ fdcId: 900003, en: "Water, tap" }]);
  });

  it("falla si al CSV le falta una columna", () => {
    expect(() => readSrLegacy({ food: '"fdc_id","description"\n', foodCategory: CATEGORY, foodNutrient: NUTRIENT })).toThrow(
      "USDA: a food.csv le falta la columna food_category_id",
    );
  });
});
