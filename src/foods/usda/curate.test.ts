import { describe, expect, it } from "vitest";
import { curateUsda, variantKey } from "@/foods/usda/curate";
import type { UsdaRawFood } from "@/foods/usda/sr-legacy";

let nextId = 100;
function raw(en: string, category = "Vegetables and Vegetable Products", values: Partial<UsdaRawFood> = {}): UsdaRawFood {
  nextId += 1;
  return { fdcId: nextId, en, category, kcal: 50, proteinG: 2, carbsG: 8, fatG: 1, fiberG: 2, sodiumMg: 10, ...values };
}

const reasons = (foods: UsdaRawFood[]) => Object.fromEntries(curateUsda(foods).dropped.map((d) => [d.en, d.reason]));

describe("curateUsda", () => {
  it("deja afuera categorías enteras, marcas, comida rápida, bebés, importados y lo que no se consigue", () => {
    expect(
      reasons([
        raw("Babyfood, carrots, strained", "Baby Foods"),
        raw("McDONALD'S, Hamburger", "Fast Foods"),
        raw("Snacks, KELLOGG'S, Rice Krispies Treats", "Snacks"),
        raw("Archway Home Style Cookies, Oatmeal", "Baked Products"),
        raw("Lamb, New Zealand, imported, leg, raw", "Lamb, Veal, and Game Products"),
        raw("Veal, leg (top round), raw", "Lamb, Veal, and Game Products"),
        raw("Game meat, bison, ground, raw", "Lamb, Veal, and Game Products"),
        raw("Taro, cooked, without salt"),
        raw("Soup, chicken noodle, canned, condensed", "Soups, Sauces, and Gravies"),
        raw("Chicken, broilers or fryers, skin only, raw", "Poultry Products"),
        raw("Beef, retail cuts, separable fat, raw", "Beef Products"),
      ]),
    ).toEqual({
      "Babyfood, carrots, strained": "para bebés",
      "McDONALD'S, Hamburger": "comida rápida",
      "Snacks, KELLOGG'S, Rice Krispies Treats": "marca",
      "Archway Home Style Cookies, Oatmeal": "marca",
      "Lamb, New Zealand, imported, leg, raw": "importado",
      "Veal, leg (top round), raw": "no se come acá",
      "Game meat, bison, ground, raw": "no se consigue",
      "Taro, cooked, without salt": "no se consigue",
      "Soup, chicken noodle, canned, condensed": "de EE. UU.",
      "Chicken, broilers or fryers, skin only, raw": "variante de EE. UU.",
      "Beef, retail cuts, separable fat, raw": "grasa sola",
    });
  });

  it("deja pasar lo genérico, el conejo y lo que está en los rangos de la app", () => {
    const keep = [
      raw("Bananas, raw", "Fruits and Fruit Juices"),
      raw("Game meat, rabbit, wild, raw", "Lamb, Veal, and Game Products"),
      raw("Oil, olive, salad or cooking", "Fats and Oils", { kcal: 884, proteinG: 0, carbsG: 0, fatG: 100 }),
    ];
    const lard = raw("Lard", "Fats and Oils", { kcal: 902, proteinG: 0, carbsG: 0, fatG: 100 });
    const { kept, dropped } = curateUsda([...keep, lard]);
    expect(kept.map((f) => f.en)).toEqual(keep.map((f) => f.en));
    expect(dropped).toEqual([{ fdcId: lard.fdcId, en: "Lard", reason: "fuera de rango" }]);
  });

  it("de cada familia de variantes queda una: todas las calidades, sin sal y escurrido", () => {
    const foods = [
      raw("Beef, flank, steak, separable lean only, trimmed to 0\" fat, choice, raw", "Beef Products"),
      raw("Beef, flank, steak, separable lean only, trimmed to 0\" fat, all grades, raw", "Beef Products"),
      raw("Beef, flank, steak, separable lean only, trimmed to 0\" fat, select, raw", "Beef Products"),
      raw("Lentils, mature seeds, cooked, boiled, with salt", "Legumes and Legume Products"),
      raw("Lentils, mature seeds, cooked, boiled, without salt", "Legumes and Legume Products"),
      raw("Corn, sweet, yellow, canned, whole kernel, regular pack, solids and liquids"),
      raw("Corn, sweet, yellow, canned, whole kernel, drained solids"),
    ];
    const { kept, dropped } = curateUsda(foods);
    expect(kept.map((f) => f.en)).toEqual([
      "Beef, flank, steak, separable lean only, trimmed to 0\" fat, all grades, raw",
      "Lentils, mature seeds, cooked, boiled, without salt",
      "Corn, sweet, yellow, canned, whole kernel, drained solids",
    ]);
    expect(dropped.every((d) => d.reason === "variante")).toBe(true);
  });

  it("es determinista: el orden de entrada no cambia el resultado", () => {
    const foods = [
      raw("Pasta, cooked, enriched, with added salt", "Cereal Grains and Pasta"),
      raw("Pasta, cooked, enriched, without added salt", "Cereal Grains and Pasta"),
      raw("Pasta, cooked, unenriched, without added salt", "Cereal Grains and Pasta"),
    ];
    const a = curateUsda(foods);
    const b = curateUsda([...foods].reverse());
    expect(b).toEqual(a);
    expect(a.kept.map((f) => f.en)).toEqual(["Pasta, cooked, enriched, without added salt"]);
  });
});

describe("variantKey", () => {
  it("saca grado, recorte, sal, enriquecido, almíbar y leche", () => {
    expect(variantKey('Beef, rib, separable lean only, trimmed to 1/8" fat, choice, cooked, roasted')).toBe(
      "Beef, rib, separable lean only, cooked, roasted",
    );
    expect(variantKey("Peaches, canned, heavy syrup pack, solids and liquids")).toBe("Peaches, canned");
    expect(variantKey("Cocoa mix, powder, prepared with 2% milk")).toBe("Cocoa mix, powder");
  });
});
