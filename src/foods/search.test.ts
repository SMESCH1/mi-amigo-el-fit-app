import { describe, expect, it } from "vitest";
import { addAlias, markFoodUsed, updateFood, verifyFood } from "@/foods/repo";
import { contentWords, frequentFoods, recentFoods, searchFinds, searchFoodMatches, searchFoods } from "@/foods/search";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

const names = (foods: { name: string }[]) => foods.map((f) => f.name);

describe("contentWords (plan 9, H13)", () => {
  it("las palabras que exige la búsqueda, sin artículos ni preposiciones", () => {
    expect(contentWords("Fideos con tuco")).toEqual(["fideos", "tuco"]);
    expect(contentWords("de la")).toEqual([]);
    expect(contentWords(" ,; ")).toEqual([]);
  });
});

describe("searchFoods", () => {
  it("una estimación verificada rankea con los propios", () => {
    const db = testDb();
    makeFood(db, { name: "Arroz blanco hervido", source: "argenfoods", sourceRef: "Cereales-1" });
    const chaufa = makeFood(db, { name: "Arroz chaufa", source: "llm" });
    verifyFood(db, chaufa.id);
    expect(searchFoods(db, "arroz")[0]?.name).toBe("Arroz chaufa");
  });

  it("a igual uso, pone primero lo más reciente", () => {
    const db = testDb();
    const integral = makeFood(db, { name: "Arroz integral" });
    const yamani = makeFood(db, { name: "Arroz yamaní" });
    markFoodUsed(db, integral.id, "2026-11-09T10:00:00.000Z");
    markFoodUsed(db, yamani.id, "2026-11-10T10:00:00.000Z");
    expect(names(searchFoods(db, "arroz"))).toEqual(["Arroz yamaní", "Arroz integral"]);
  });

  it("busca por marca y refleja los cambios de nombre", () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur", brand: "La Serenísima" });
    expect(searchFoods(db, "serenisima").map((f) => f.id)).toEqual([yogur.id]);
    updateFood(db, yogur.id, { name: "Yogur bebible" });
    expect(searchFoods(db, "bebible").map((f) => f.id)).toEqual([yogur.id]);
  });

  it("trata un límite inválido como 1", () => {
    const db = testDb();
    makeFood(db, { name: "Arroz a" });
    makeFood(db, { name: "Arroz b" });
    expect(searchFoods(db, "arroz", -1)).toHaveLength(1);
  });

  it("encuentra sin acentos y por prefijo", () => {
    const db = testDb();
    makeFood(db, { name: "Limón, jugo", source: "argenfoods", sourceRef: "Frutas-1" });
    expect(names(searchFoods(db, "limon"))).toEqual(["Limón, jugo"]);
    expect(searchFoods(db, "lim")).toHaveLength(1);
  });

  it("si hay alimentos con todas las palabras, muestra solo esos", () => {
    const db = testDb();
    makeFood(db, { name: "Arroz con pollo" });
    makeFood(db, { name: "Arroz hervido" });
    expect(searchFoodMatches(db, "arroz pollo")).toMatchObject({ partial: false });
    expect(names(searchFoods(db, "arroz pollo"))).toEqual(["Arroz con pollo"]);
  });

  it("ordena propios, después fuentes externas y al final estimaciones sin verificar", () => {
    const db = testDb();
    makeFood(db, { name: "Arroz blanco hervido", source: "argenfoods", sourceRef: "Cereales-1" });
    makeFood(db, { name: "Arroz con leche", source: "llm" });
    makeFood(db, { name: "Arroz de la vianda", source: "custom" });
    expect(names(searchFoods(db, "arroz"))).toEqual(["Arroz de la vianda", "Arroz blanco hervido", "Arroz con leche"]);
  });

  it("dentro del mismo nivel pone primero lo más usado", () => {
    const db = testDb();
    makeFood(db, { name: "Arroz integral hervido", source: "argenfoods", sourceRef: "Cereales-1" });
    const blanco = makeFood(db, { name: "Arroz blanco hervido", source: "argenfoods", sourceRef: "Cereales-2" });
    markFoodUsed(db, blanco.id, "2026-11-10T12:00:00.000Z");
    expect(searchFoods(db, "arroz")[0]?.name).toBe("Arroz blanco hervido");
  });

  it("a igual uso, ARGENFOODS, después Open Food Facts y la USDA al final; lo usado de la USDA sube", () => {
    const db = testDb();
    const usda = makeFood(db, { name: "Avena arrollada, cruda", source: "usda", sourceRef: "173904" });
    makeFood(db, { name: "Avena instantánea", source: "off", sourceRef: "7790000000001" });
    makeFood(db, { name: "Avena (Avena sativa)", source: "argenfoods", sourceRef: "Cereales-9" });
    makeFood(db, { name: "Avena estimada", source: "llm" });
    expect(names(searchFoods(db, "avena"))).toEqual([
      "Avena (Avena sativa)",
      "Avena instantánea",
      "Avena arrollada, cruda",
      "Avena estimada",
    ]);
    markFoodUsed(db, usda.id, "2026-11-10T08:00:00.000Z");
    expect(searchFoods(db, "avena")[0]?.name).toBe("Avena arrollada, cruda");
  });

  it("encuentra en singular lo que se busca en plural", () => {
    const db = testDb();
    makeFood(db, { name: "Huevo de gallina, entero, crudo" });
    makeFood(db, { name: "Uva, fresca" });
    makeFood(db, { name: "Papa, frita, bastón" });
    expect(names(searchFoods(db, "huevos"))).toEqual(["Huevo de gallina, entero, crudo"]);
    expect(names(searchFoods(db, "uvas"))).toEqual(["Uva, fresca"]);
    expect(names(searchFoods(db, "papas fritas"))).toEqual(["Papa, frita, bastón"]);
  });

  it("entiende los plurales en -es y en -ces", () => {
    const db = testDb();
    makeFood(db, { name: "Pan francés" });
    makeFood(db, { name: "Limón, jugo" });
    makeFood(db, { name: "Nuez, pepita" });
    expect(names(searchFoods(db, "panes"))).toEqual(["Pan francés"]);
    expect(names(searchFoods(db, "limones"))).toEqual(["Limón, jugo"]);
    expect(names(searchFoods(db, "nueces"))).toEqual(["Nuez, pepita"]);
  });

  it("acepta la palabra en el otro género", () => {
    const db = testDb();
    makeFood(db, { name: "Vacuno, jugo de carne" });
    makeFood(db, { name: "Batata, frita" });
    expect(names(searchFoods(db, "carne vacuna"))).toEqual(["Vacuno, jugo de carne"]);
    expect(names(searchFoods(db, "batata frito"))).toEqual(["Batata, frita"]);
  });

  it("ignora artículos y preposiciones, salvo que no haya otra palabra", () => {
    const db = testDb();
    makeFood(db, { name: "Pollo, milanesa" });
    makeFood(db, { name: "Dulce de leche" });
    expect(names(searchFoods(db, "milanesa de pollo"))).toEqual(["Pollo, milanesa"]);
    expect(names(searchFoods(db, "de"))).toEqual(["Dulce de leche"]);
  });

  it("no recorta palabras de tres letras", () => {
    const db = testDb();
    makeFood(db, { name: "Carne de res" });
    makeFood(db, { name: "Remolacha, hervida" });
    expect(names(searchFoods(db, "res"))).toEqual(["Carne de res"]);
  });

  it("encuentra por alias y devuelve vacío sin palabras", () => {
    const db = testDb();
    const palta = makeFood(db, { name: "Palta" });
    addAlias(db, palta.id, "aguacate");
    expect(searchFoods(db, "aguacate").map((f) => f.id)).toEqual([palta.id]);
    expect(searchFoods(db, " ,, ")).toEqual([]);
  });
});

describe("searchFoods: sinónimos (plan 10)", () => {
  it("cocido encuentra hervido, y al revés", () => {
    const db = testDb();
    makeFood(db, { name: "Fideos, hervidos", source: "argenfoods", sourceRef: "Cereales-3" });
    makeFood(db, { name: "Garbanzo, cocido", source: "usda", sourceRef: "173757" });
    expect(names(searchFoods(db, "fideos cocidos"))).toEqual(["Fideos, hervidos"]);
    expect(names(searchFoods(db, "garbanzos hervidos"))).toEqual(["Garbanzo, cocido"]);
  });

  it("los nombres de otros países encuentran los de acá, sin alias", () => {
    const db = testDb();
    makeFood(db, { name: "Palta, cruda" });
    makeFood(db, { name: "Frutilla, fresca" });
    makeFood(db, { name: "Choclo, en lata" });
    expect(names(searchFoods(db, "aguacate"))).toEqual(["Palta, cruda"]);
    expect(names(searchFoods(db, "fresas"))).toEqual(["Frutilla, fresca"]);
    expect(names(searchFoods(db, "maíz enlatado"))).toEqual(["Choclo, en lata"]);
  });

  it("un sinónimo de varias palabras: judías verdes es chaucha y gaseosa encuentra bebida cola", () => {
    const db = testDb();
    makeFood(db, { name: "Chaucha, hervida" });
    makeFood(db, { name: "Poroto blanco, hervido" });
    makeFood(db, { name: "Bebida cola, regular" });
    expect(names(searchFoods(db, "judías verdes"))).toEqual(["Chaucha, hervida"]);
    expect(names(searchFoods(db, "judías"))).toEqual(["Poroto blanco, hervido"]);
    expect(names(searchFoods(db, "gaseosa"))).toEqual(["Bebida cola, regular"]);
  });
});

describe("searchFoods: errores de tipeo (plan 10)", () => {
  it("corrige una palabra que no encuentra nada con la más cercana de la base", () => {
    const db = testDb();
    makeFood(db, { name: "Banana" });
    makeFood(db, { name: "Zanahoria, cruda" });
    makeFood(db, { name: "Pollo, pechuga" });
    expect(names(searchFoods(db, "bannana"))).toEqual(["Banana"]);
    expect(names(searchFoods(db, "zanahroia"))).toEqual(["Zanahoria, cruda"]);
    expect(names(searchFoods(db, "pechuga de polo"))).toEqual(["Pollo, pechuga"]);
  });

  it("corrige hacia un sinónimo de la tabla aunque la base no tenga esa palabra", () => {
    const db = testDb();
    makeFood(db, { name: "Palta, cruda" });
    expect(names(searchFoods(db, "aguacte"))).toEqual(["Palta, cruda"]);
  });

  it("no corrige lo que ya encuentra algo ni las palabras cortas", () => {
    const db = testDb();
    makeFood(db, { name: "Pera, fresca" });
    makeFood(db, { name: "Perejil" });
    makeFood(db, { name: "Pan francés" });
    expect(names(searchFoods(db, "pere"))).toEqual(["Perejil"]);
    expect(searchFoods(db, "pam")).toEqual([]);
  });

  it("usa el vocabulario de ese momento: un alimento recién creado ya corrige", () => {
    const db = testDb();
    expect(searchFoods(db, "kinotto")).toEqual([]);
    makeFood(db, { name: "Kinoto, en almíbar" });
    expect(names(searchFoods(db, "kinotto"))).toEqual(["Kinoto, en almíbar"]);
  });

  it("corrige también con las palabras de los otros nombres", () => {
    const db = testDb();
    const mate = makeFood(db, { name: "Infusión de yerba" });
    addAlias(db, mate.id, "mate cocido");
    expect(searchFoods(db, "matte").map((f) => f.id)).toEqual([mate.id]);
  });

  it("dice cuándo corrigió: lo corregido no es lo que se escribió (H21)", () => {
    const db = testDb();
    makeFood(db, { name: "Mote, en lata" });
    makeFood(db, { name: "Banana" });
    expect(searchFoodMatches(db, "banana")).toMatchObject({ corrected: false });
    expect(searchFoodMatches(db, "mate")).toMatchObject({ foods: [{ name: "Mote, en lata" }], partial: false, corrected: true });
  });
});

describe("searchFoods: primero lo escrito, después los sinónimos (H22)", () => {
  it("lo que tiene la palabra escrita va antes que lo que la tiene por un sinónimo", () => {
    const db = testDb();
    makeFood(db, { name: "Aceite de maíz", source: "usda", sourceRef: "1" });
    makeFood(db, { name: "Choclo amarillo, crudo, en granos", source: "usda", sourceRef: "2" });
    expect(names(searchFoods(db, "choclo"))).toEqual(["Choclo amarillo, crudo, en granos", "Aceite de maíz"]);
    expect(names(searchFoods(db, "maíz"))).toEqual(["Aceite de maíz", "Choclo amarillo, crudo, en granos"]);
  });

  it("con dos palabras, primero las que tienen las dos como se escribieron", () => {
    const db = testDb();
    makeFood(db, { name: "Pollo, molleja, cocida" });
    makeFood(db, { name: "Pechuga de pollo, sin piel, hervida" });
    expect(names(searchFoods(db, "pollo hervido"))).toEqual(["Pechuga de pollo, sin piel, hervida", "Pollo, molleja, cocida"]);
  });

  it("lo usado no pasa adelante de lo escrito, pero sigue en la lista", () => {
    const db = testDb();
    const pasta = makeFood(db, { name: "Pasta de maní" });
    markFoodUsed(db, pasta.id, "2026-11-10T12:00:00.000Z");
    makeFood(db, { name: "Fideos, hervidos" });
    expect(names(searchFoods(db, "fideos"))).toEqual(["Fideos, hervidos", "Pasta de maní"]);
  });

  it("no repite y respeta el límite", () => {
    const db = testDb();
    makeFood(db, { name: "Fideos, hervidos" });
    makeFood(db, { name: "Fideos, secos" });
    makeFood(db, { name: "Pasta, hervida" });
    // Con lugar para dos, van los dos que dicen fideos (entre ellos, el orden de siempre); la pasta queda afuera.
    expect(names(searchFoods(db, "fideos", 2)).sort()).toEqual(["Fideos, hervidos", "Fideos, secos"]);
    expect(searchFoods(db, "fideos", 3)).toHaveLength(3);
    expect(new Set(searchFoods(db, "fideos", 10).map((f) => f.id)).size).toBe(3);
  });
});

describe("searchFoodMatches: coincidencia parcial (plan 10)", () => {
  it("sin ninguno con todas las palabras, los que tienen al menos la mitad, primero los que tienen más", () => {
    const db = testDb();
    makeFood(db, { name: "Arroz con pollo" });
    makeFood(db, { name: "Arroz blanco" });
    makeFood(db, { name: "Pollo al horno con papas" });
    makeFood(db, { name: "Fideos con tuco" });
    const result = searchFoodMatches(db, "arroz con pollo y tuco y papas");
    expect(result.partial).toBe(true);
    // 4 palabras: hacen falta 2. "Arroz con pollo" y "Pollo al horno con papas" tienen 2; los otros, 1.
    expect(names(result.foods)).toEqual(["Pollo al horno con papas", "Arroz con pollo"]);
  });

  it("con dos palabras alcanza una, y el orden de siempre desempata", () => {
    const db = testDb();
    makeFood(db, { name: "Fideos con tuco", source: "argenfoods", sourceRef: "Misc-1" });
    const usado = makeFood(db, { name: "Fideos al pesto" });
    markFoodUsed(db, usado.id, "2026-11-10T21:00:00.000Z");
    const result = searchFoodMatches(db, "fideos con salsa");
    expect(result).toMatchObject({ partial: true });
    expect(names(result.foods)).toEqual(["Fideos al pesto", "Fideos con tuco"]);
  });

  it("con una sola palabra no hay parcial", () => {
    const db = testDb();
    makeFood(db, { name: "Arroz" });
    expect(searchFoodMatches(db, "yerba")).toEqual({ foods: [], partial: false, corrected: false });
  });

  it("primero corrige el tipeo: si así aparecen todas las palabras, no es parcial, pero sí corregido", () => {
    const db = testDb();
    makeFood(db, { name: "Banana, licuado con leche" });
    makeFood(db, { name: "Leche entera" });
    const result = searchFoodMatches(db, "licuado de bannana");
    expect(result).toMatchObject({ partial: false, corrected: true });
    expect(names(result.foods)).toEqual(["Banana, licuado con leche"]);
  });

  it("con minPartialWords: 2, dos palabras no traen lo que tiene una sola; tres o más, sí (H24)", () => {
    const db = testDb();
    makeFood(db, { name: "Fideos con tuco" });
    makeFood(db, { name: "Arroz con pollo" });
    expect(searchFoodMatches(db, "fideos con salsa", 20, { minPartialWords: 2 })).toEqual({ foods: [], partial: false, corrected: false });
    const three = searchFoodMatches(db, "arroz con pollo y salsa", 20, { minPartialWords: 2 });
    expect(three).toMatchObject({ partial: true });
    expect(names(three.foods)).toEqual(["Arroz con pollo"]);
  });

  it("respeta el límite", () => {
    const db = testDb();
    for (const n of ["a", "b", "c"]) makeFood(db, { name: `Arroz ${n}` });
    expect(searchFoodMatches(db, "arroz tuco", 2).foods).toHaveLength(2);
  });
});

describe("recentFoods y frequentFoods", () => {
  it("solo incluyen alimentos usados, en el orden que corresponde", () => {
    const db = testDb();
    const a = makeFood(db, { name: "Avena" });
    const b = makeFood(db, { name: "Banana" });
    makeFood(db, { name: "Nunca usado" });
    markFoodUsed(db, a.id, "2026-11-08T10:00:00.000Z");
    markFoodUsed(db, a.id, "2026-11-09T10:00:00.000Z");
    markFoodUsed(db, b.id, "2026-11-10T10:00:00.000Z");
    expect(names(recentFoods(db))).toEqual(["Banana", "Avena"]);
    expect(names(frequentFoods(db))).toEqual(["Avena", "Banana"]);
  });
});

describe("searchFinds (plan 9)", () => {
  it("dice si la búsqueda encuentra ese alimento, por nombre o por alias, sin importar el orden", () => {
    const db = testDb();
    const tallarines = makeFood(db, { name: "Trigo, tallarines, frescos, hervidos", source: "argenfoods", sourceRef: "Cereales-47" });
    for (let i = 0; i < 25; i++) makeFood(db, { name: `Tallarines caseros ${i}` });
    expect(searchFinds(db, "tallarines hervidos", tallarines.id)).toBe(true);
    expect(searchFinds(db, "tallarines", tallarines.id)).toBe(true);
    expect(searchFinds(db, "fideos", tallarines.id)).toBe(false);
    addAlias(db, tallarines.id, "fideos con tuco");
    expect(searchFinds(db, "fideos", tallarines.id)).toBe(true);
    expect(searchFinds(db, " ,, ", tallarines.id)).toBe(false);
  });
});
