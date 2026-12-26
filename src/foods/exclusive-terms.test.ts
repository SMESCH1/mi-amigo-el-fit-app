import { describe, expect, it } from "vitest";
import { contradiction, EXCLUSIVE_GROUPS } from "@/foods/exclusive-terms";
import { textWords } from "@/foods/text";

describe("contradiction", () => {
  it("crudo contra cocido, con plural, género y tildes", () => {
    expect(contradiction("una taza de arroz hervido", "Arroz, grano, blanco, pulido, crudo")).toBe("crudo o cocido");
    expect(contradiction("una taza de arroz hervido", "Arroz, grano, blanco, pulido, hervido")).toBeNull();
    expect(contradiction("2 zanahorias crudas", "Zapallo, pulpa, hervido")).toBe("crudo o cocido");
    expect(contradiction("lentejas guisadas", "Lenteja, semilla entera, seca, cruda")).toBe("crudo o cocido");
  });

  it("hervido, frito, al horno y a la parrilla se excluyen entre sí; cocido no dice cómo", () => {
    expect(contradiction("pollo al horno", "Pollo, asado a la parrilla")).toBe("cómo se cocinó");
    expect(contradiction("pollo al horno", "Pollo, hervido")).toBe("cómo se cocinó");
    expect(contradiction("pollo al horno", "Pollo, asado al horno")).toBeNull();
    expect(contradiction("2 huevos fritos", "Huevo de gallina, clara, cocido")).toBeNull();
    expect(contradiction("brócoli al vapor", "Brócoli, hervido")).toBeNull();
    expect(contradiction("papas fritas", "Papa, pulpa sin cáscara, hervida")).toBe("cómo se cocinó");
  });

  it("entero contra descremado, con azúcar contra sin azúcar, integral contra blanco", () => {
    expect(contradiction("un vaso de leche descremada", "Leche de vaca, entera, fluida, pasteurizada")).toBe("entero o descremado");
    expect(contradiction("leche descremada", "Leche de vaca parcialm. descremada, adic. con vit A y D")).toBeNull();
    expect(contradiction("yogur entero", "Yogur descremado bebible")).toBe("entero o descremado");
    expect(contradiction("un café sin azúcar", "Café con azúcar")).toBe("con o sin azúcar");
    expect(contradiction("una coca zero", "Gaseosa cola con azúcar")).toBe("con o sin azúcar");
    expect(contradiction("arroz integral", "Arroz, grano, blanco, pulido, hervido")).toBe("integral o blanco");
  });

  it("light contra común, fresco contra seco o de lata, en polvo contra líquido", () => {
    expect(contradiction("hamburguesa light", "Hamburguesas regulares de carne vacuna asadas")).toBe("light o común");
    expect(contradiction("arvejas secas", "Arveja, semilla, fresca, hervida")).toBe("fresco o seco");
    expect(contradiction("arvejas de lata", "Arveja, semilla, fresca, hervida")).toBe("fresco o de lata");
    expect(contradiction("arvejas de lata", "Arveja, semilla, fresca, enlatada")).toBeNull();
    expect(contradiction("leche en polvo", "Leche de vaca, entera, fluida")).toBe("en polvo o líquido");
  });

  it("los términos de dos palabras van seguidos", () => {
    expect(contradiction("maní sin sal", "Maní salado")).toBe("con o sin sal");
    expect(contradiction("café con leche y azúcar", "Café sin azúcar")).toBeNull();
    expect(contradiction("pollo sin piel", "Pollo con piel, asado")).toBe("con o sin piel");
  });

  it("un candidato que no nombra ninguna opción no contradice, y un texto sin opciones no descarta nada", () => {
    expect(contradiction("una banana hervida", "Banana, pulpa")).toBeNull();
    expect(contradiction("2 bananas", "Banana, frita")).toBeNull();
    expect(contradiction("", "Arroz, crudo")).toBeNull();
  });

  it("si el texto nombra dos opciones, vale cualquiera de las dos", () => {
    expect(contradiction("tomate crudo y zapallo cocido", "Tomate, fresco, crudo")).toBeNull();
    expect(contradiction("tomate crudo y zapallo cocido", "Zapallo, pulpa, hervido")).toBeNull();
  });

  it("cada término está en minúscula, sin tildes, y es una o dos palabras", () => {
    for (const group of EXCLUSIVE_GROUPS) {
      for (const term of group.options.flat()) {
        expect(textWords(term).join(" "), term).toBe(term);
        expect(term.split(" ").length, term).toBeLessThanOrEqual(2);
      }
    }
  });
});
