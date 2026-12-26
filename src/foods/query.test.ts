import { describe, expect, it } from "vitest";
import { buildFtsQuery, groupMatch, parseQuery, withCorrections, writtenOnly } from "@/foods/query";

describe("buildFtsQuery", () => {
  it("arma tokens sin tildes, con la ñ como n (como el índice) y con números", () => {
    expect(buildFtsQuery("Ñoquis de 1/2 kg x2")).toBe('("noquis"* OR "noqui"*) AND "1"* AND "2"* AND "kg"* AND "x2"*');
  });

  it("arma un prefijo por palabra, con sus variantes y sus sinónimos, e ignora signos", () => {
    expect(buildFtsQuery("Arroz, hervido!")).toBe('"arroz"* AND ("cocido"* OR "cocida"* OR "hervido"* OR "hervida"*)');
  });

  it("neutraliza comillas y operadores de FTS5", () => {
    expect(buildFtsQuery('pan" OR "x')).toBe('"pan"* AND "or"* AND "x"*');
  });

  it("devuelve null si no hay palabras", () => {
    expect(buildFtsQuery("  ,; ")).toBeNull();
  });

  it("un sinónimo de varias palabras va con AND dentro del grupo", () => {
    expect(buildFtsQuery("gaseosa")).toBe('("gaseosa"* OR ("bebida"* AND "cola"*) OR "coca"* OR "refresco"* OR "refresca"*)');
  });
});

describe("parseQuery", () => {
  it("un grupo por palabra, sin artículos ni preposiciones", () => {
    expect(parseQuery("milanesa de pollo").map((g) => g.words)).toEqual([["milanesa"], ["pollo"]]);
  });

  it("junta en un grupo las palabras de un sinónimo de varias", () => {
    expect(parseQuery("chauchas judías verdes").map((g) => g.words)).toEqual([["chauchas"], ["judias", "verdes"]]);
  });

  it("guarda lo escrito, con plural y género pero sin los sinónimos (H22)", () => {
    const [choclo, cocidos] = parseQuery("choclos cocidos");
    expect(choclo.written).toEqual([[["choclos", "choclo", "chocla"]]]);
    expect(cocidos.written).toEqual([[["cocidos", "cocido", "cocida"]]]);
    expect(groupMatch(writtenOnly([cocidos])[0])).toBe('("cocidos"* OR "cocido"* OR "cocida"*)');
    expect(parseQuery("judías verdes")[0].written).toEqual([[["judias", "judia", "judio"], ["verdes", "verd", "verde"]]]);
    expect(parseQuery("arroz")[0].written).toEqual([[["arroz"]]]);
  });

  it("marca para corregir solo palabras de 4 letras o más, sin números y fuera de la tabla", () => {
    expect(parseQuery("bannana con té x2 palta").map((g) => g.typoWord)).toEqual(["bannana", null, null, null]);
    expect(parseQuery("Limón").map((g) => g.typoWord)).toEqual(["limon"]);
  });
});

describe("withCorrections", () => {
  it("suma las correcciones; una de la tabla trae su grupo", () => {
    const [group] = parseQuery("aguacte");
    expect(groupMatch(withCorrections(group, ["aguacate"]))).toBe('("aguacte"* OR "palta"* OR "aguacate"*)');
    const [banana] = parseQuery("bannana");
    const fixed = withCorrections(banana, ["banana"]);
    expect(fixed.typoWord).toBeNull();
    expect(groupMatch(fixed)).toBe('("bannana"* OR "bannano"* OR "banana"* OR "platano"* OR "platana"*)');
    // Lo escrito suma la corrección, sin sus sinónimos.
    expect(groupMatch(writtenOnly([fixed])[0])).toBe('("bannana"* OR "bannano"* OR "banana"*)');
  });
});
