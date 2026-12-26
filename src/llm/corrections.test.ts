import { describe, expect, it } from "vitest";
import { addEntry, getEntry } from "@/diary/entries";
import { addAlias, deleteAlias, listAliases } from "@/foods/repo";
import { searchFoods } from "@/foods/search";
import { changeEntryFoodLearning, learnableAlias, learnedAliasFor, listLearnedAliases } from "@/llm/corrections";
import { testDb } from "@/test/db";
import { makeFood, makeParsedEntry } from "@/test/factories";

describe("changeEntryFoodLearning", () => {
  it("cambia el alimento y el nombre que buscó Claude queda como otro nombre del elegido", () => {
    const db = testDb();
    const estimado = makeFood(db, { name: "fideos con tuco", source: "llm" });
    const tallarines = makeFood(db, { name: "Trigo, tallarines, frescos, hervidos", source: "argenfoods", sourceRef: "Cereales-47" });
    const entry = makeParsedEntry(db, { foodId: estimado.id, texto: "un plato de fideos con tuco", nombre: "Fideos con tuco " });
    const { entry: changed, alias } = changeEntryFoodLearning(db, entry.id, tallarines.id, { grams: 300 });
    expect(changed).toMatchObject({ foodId: tallarines.id, grams: 300, status: "ok" });
    expect(alias).toBe("fideos con tuco");
    expect(listAliases(db, tallarines.id)).toEqual(["fideos con tuco"]);
    expect(searchFoods(db, "fideos con tuco").map((f) => f.id)).toContain(tallarines.id);
  });

  it("no aprende si la búsqueda ya lo encuentra con ese nombre", () => {
    const db = testDb();
    const crudo = makeFood(db, { name: "Arroz, grano, blanco, pulido, crudo", source: "argenfoods", sourceRef: "Cereales-1" });
    const hervido = makeFood(db, { name: "Arroz, grano, blanco, pulido, hervido", source: "argenfoods", sourceRef: "Cereales-2" });
    const entry = makeParsedEntry(db, { foodId: crudo.id, texto: "un plato de arroz", nombre: "arroz blanco" });
    expect(changeEntryFoodLearning(db, entry.id, hervido.id).alias).toBeNull();
    expect(listAliases(db, hervido.id)).toEqual([]);
  });

  it("solo con una entrada sin revisar de un texto libre, y si el alimento cambia", () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const fruta = makeFood(db, { name: "Fruta de estación" });

    const manual = addEntry(db, { date: "2026-11-12", meal: "cena", foodId: banana.id, grams: 100 });
    expect(changeEntryFoodLearning(db, manual.id, fruta.id).alias).toBeNull();

    const same = makeParsedEntry(db, { foodId: banana.id, nombre: "una fruta" });
    expect(changeEntryFoodLearning(db, same.id, banana.id, { grams: 150 }).alias).toBeNull();

    const reviewed = makeParsedEntry(db, { foodId: banana.id, nombre: "una fruta" });
    changeEntryFoodLearning(db, reviewed.id, banana.id);
    expect(getEntry(db, reviewed.id)?.status).toBe("ok");
    expect(changeEntryFoodLearning(db, reviewed.id, fruta.id).alias).toBeNull();

    expect(listAliases(db, fruta.id)).toEqual([]);
    expect(listAliases(db, banana.id)).toEqual([]);
  });

  it("no aprende un nombre de más de 60 letras, y un alias repetido no se duplica", () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const otro = makeFood(db, { name: "Otro" });
    const long = makeParsedEntry(db, { foodId: otro.id, nombre: "x".repeat(61) });
    expect(changeEntryFoodLearning(db, long.id, banana.id).alias).toBeNull();
    // "plátano" ya es sinónimo de banana (plan 10): la búsqueda lo encuentra y no hace falta aprenderlo. Con "cambur" sí.
    const first = makeParsedEntry(db, { foodId: otro.id, nombre: "cambur" });
    expect(changeEntryFoodLearning(db, first.id, banana.id).alias).toBe("cambur");
    expect(listAliases(db, banana.id)).toEqual(["cambur"]);
  });

  it("solo aprende nombres de 1 a 3 palabras para buscar: un plato con guarnición no (H13)", () => {
    const db = testDb();
    const estimado = makeFood(db, { name: "Estimado", source: "llm" });
    const milanesa = makeFood(db, { name: "Vacuno, milanesa, napolitana", source: "argenfoods", sourceRef: "Carnes-9" });
    const papas = makeFood(db, { name: "Papa, frita", source: "argenfoods", sourceRef: "Hortalizas-3" });
    const plato = makeParsedEntry(db, { foodId: estimado.id, texto: "mila napo con fritas", nombre: "milanesa napolitana con papas fritas" });
    expect(changeEntryFoodLearning(db, plato.id, milanesa.id).alias).toBeNull();
    expect(listAliases(db, milanesa.id)).toEqual([]);
    // Si se hubiera aprendido, "papas fritas" encontraría primero la milanesa.
    expect(searchFoods(db, "papas fritas").map((f) => f.id)).toEqual([papas.id]);

    // "mila napo" ya encuentra la milanesa por prefijo: se prueba con uno que no.
    const corto = makeParsedEntry(db, { foodId: estimado.id, texto: "milanga napo con fritas", nombre: "Milanga  napo" });
    expect(changeEntryFoodLearning(db, corto.id, milanesa.id).alias).toBe("milanga napo");
    expect(listAliases(db, milanesa.id)).toEqual(["milanga napo"]);
  });

  it("no aprende nombres con caracteres de control o invisibles, solo con palabras vacías o solo con números (H15)", () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const otro = makeFood(db, { name: "Otro" });
    for (const nombre of ["pan\tde molde", "pan\nde molde", "pan​de molde", "pan‮de molde", "de la", "2", "2 1/2"]) {
      const entry = makeParsedEntry(db, { foodId: otro.id, nombre });
      expect(changeEntryFoodLearning(db, entry.id, banana.id).alias, JSON.stringify(nombre)).toBeNull();
    }
    expect(listAliases(db, banana.id)).toEqual([]);
  });

  it("learnableAlias: el nombre como se aprende, o null", () => {
    expect(learnableAlias("  Fideos   con tuco ")).toBe("fideos con tuco");
    expect(learnableAlias("coca 500")).toBe("coca 500");
    expect(learnableAlias("milanesa napolitana con papas fritas")).toBeNull();
    expect(learnableAlias("mila napo")).toBe("mila napo");
    expect(learnableAlias("pan\tde molde")).toBeNull();
    expect(learnableAlias("de la")).toBeNull();
    expect(learnableAlias("2")).toBeNull();
    expect(learnableAlias(" ")).toBeNull();
  });

  it("learnedAliasFor: el nombre aprendido con el cambio de una entrada, y si todavía lo tiene", () => {
    const db = testDb();
    const estimado = makeFood(db, { name: "fruta", source: "llm" });
    const durazno = makeFood(db, { name: "Durazno, pulpa, fresco", source: "argenfoods", sourceRef: "Frutas-7" });
    const entry = makeParsedEntry(db, { foodId: estimado.id, texto: "una fruta", nombre: "Fruta" });
    changeEntryFoodLearning(db, entry.id, durazno.id);
    expect(learnedAliasFor(db, entry.id)).toEqual({ foodId: durazno.id, alias: "fruta", active: true });
    deleteAlias(db, durazno.id, "fruta");
    expect(learnedAliasFor(db, entry.id)).toEqual({ foodId: durazno.id, alias: "fruta", active: false });
    const manual = addEntry(db, { date: "2026-11-12", meal: "cena", foodId: durazno.id, grams: 100 });
    expect(learnedAliasFor(db, manual.id)).toBeNull();
    expect(learnedAliasFor(db, 999)).toBeNull();
  });

  it("listLearnedAliases: los otros nombres de ARGENFOODS y Open Food Facts, en orden; los de los propios no", () => {
    const db = testDb();
    const tallarines = makeFood(db, { name: "Trigo, tallarines, frescos, hervidos", source: "argenfoods", sourceRef: "Cereales-47" });
    const galletitas = makeFood(db, { name: "Galletitas de prueba", source: "off", sourceRef: "7791234567898" });
    const yogur = makeFood(db, { name: "Yogur de la casa" });
    const estimado = makeFood(db, { name: "Empanada", source: "llm" });
    addAlias(db, tallarines.id, "fideos con tuco");
    addAlias(db, galletitas.id, "Ñandú");
    addAlias(db, galletitas.id, "dulces");
    addAlias(db, yogur.id, "postre");
    addAlias(db, estimado.id, "empa");
    expect(listLearnedAliases(db)).toEqual([
      { foodId: galletitas.id, foodName: "Galletitas de prueba", alias: "dulces" },
      { foodId: tallarines.id, foodName: "Trigo, tallarines, frescos, hervidos", alias: "fideos con tuco" },
      { foodId: galletitas.id, foodName: "Galletitas de prueba", alias: "ñandú" },
    ]);
  });

  it("si el alimento no existe, tira y no cambia nada", () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const entry = makeParsedEntry(db, { foodId: banana.id, nombre: "fruta" });
    expect(() => changeEntryFoodLearning(db, entry.id, 999)).toThrow("Alimento 999 inexistente");
    expect(getEntry(db, entry.id)).toMatchObject({ foodId: banana.id, status: "sin_revisar" });
  });
});
