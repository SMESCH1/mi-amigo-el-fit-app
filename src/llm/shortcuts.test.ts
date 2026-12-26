import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { llmJobs, type Meal } from "@/db/schema";
import { addEntry, listDay } from "@/diary/entries";
import { saveMealFromDay } from "@/diary/saved-meals";
import { addServing, getFood, verifyFood } from "@/foods/repo";
import { createParseJob } from "@/llm/jobs";
import { findShortcut, submitFreeText } from "@/llm/shortcuts";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

const DAY = "2026-11-13";
const AYER = "2026-11-12";

describe("findShortcut", () => {
  it("lo mismo que ayer: la misma comida o la que nombra, del día anterior a la fecha", () => {
    const db = testDb();
    expect(findShortcut(db, { text: "lo mismo que ayer", date: DAY, meal: "almuerzo" })).toEqual({ kind: "ayer", fromDate: AYER, fromMeal: "almuerzo" });
    expect(findShortcut(db, { text: "igual que ayer a la noche", date: DAY, meal: "almuerzo" })).toEqual({ kind: "ayer", fromDate: AYER, fromMeal: "cena" });
  });

  it("el nombre de una comida guardada, salvo plural, tildes y signos", () => {
    const db = testDb();
    const avena = makeFood(db, { name: "Avena" });
    addEntry(db, { date: AYER, meal: "desayuno", foodId: avena.id, grams: 40 });
    const saved = saveMealFromDay(db, { name: "Desayuno de siempre", date: AYER, meal: "desayuno" });
    const at = (text: string) => findShortcut(db, { text, date: DAY, meal: "desayuno" });
    expect(at("desayuno de siempre")).toEqual({ kind: "comida_guardada", savedMealId: saved.id });
    expect(at("Desayunos de siempre!")).toEqual({ kind: "comida_guardada", savedMealId: saved.id });
    expect(at("desayuno de siempre y una banana")).toBeNull();
  });

  it("un alimento propio: su porción habitual, gramos, una medida o veces la porción", () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur de la casa", defaultServingG: 200 });
    addServing(db, yogur.id, "1 taza", 250);
    const at = (text: string) => findShortcut(db, { text, date: DAY, meal: "merienda" });
    const grams = (g: number) => ({ kind: "alimento", foodId: yogur.id, grams: g });
    expect(at("Yogur de la casa")).toEqual(grams(200));
    expect(at("150 g de yogur de la casa")).toEqual(grams(150));
    expect(at("yogur de la casa 150g")).toEqual(grams(150));
    expect(at("2 tazas de yogur de la casa")).toEqual(grams(500));
    expect(at("media porción de yogur de la casa")).toEqual(grams(100));
    expect(at("2 yogures de la casa")).toEqual(grams(400));
    expect(at("1 cucharada de yogur de la casa")).toBeNull();
    expect(at("yogur de la casa con granola")).toBeNull();
  });

  it("sin gramos ni porción habitual, o con una estimación sin confirmar, no hay atajo: va a Claude", () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const empanada = makeFood(db, { name: "Empanada de carne", source: "llm", defaultServingG: 100 });
    const at = (text: string) => findShortcut(db, { text, date: DAY, meal: "cena" });
    expect(at("banana")).toBeNull();
    expect(at("2 bananas")).toBeNull();
    expect(at("120 g de banana")).toEqual({ kind: "alimento", foodId: banana.id, grams: 120 });
    expect(at("empanada de carne")).toBeNull();
    // Confirmada, ya es del usuario.
    verifyFood(db, empanada.id);
    expect(at("empanada de carne")).toEqual({ kind: "alimento", foodId: empanada.id, grams: 100 });
  });

  it("los de ARGENFOODS y Open Food Facts no son atajo: los elige Claude entre los candidatos", () => {
    const db = testDb();
    makeFood(db, { name: "Banana, pulpa, fresca", source: "argenfoods", sourceRef: "Frutas-1", defaultServingG: 120 });
    makeFood(db, { name: "Galletitas de prueba", source: "off", sourceRef: "7791234567898", defaultServingG: 30 });
    expect(findShortcut(db, { text: "banana, pulpa, fresca", date: DAY, meal: "cena" })).toBeNull();
    expect(findShortcut(db, { text: "galletitas de prueba", date: DAY, meal: "cena" })).toBeNull();
  });

  it("el nombre se compara sin cambio de género: «una coca» no es Coco ni «frutas secas» son Frutos secos (H14)", () => {
    const db = testDb();
    const coco = makeFood(db, { name: "Coco", defaultServingG: 30 });
    const frutos = makeFood(db, { name: "Frutos secos", defaultServingG: 30 });
    addEntry(db, { date: AYER, meal: "cena", foodId: coco.id, grams: 30 });
    saveMealFromDay(db, { name: "Cena liviana", date: AYER, meal: "cena" });
    const at = (text: string) => findShortcut(db, { text, date: DAY, meal: "merienda" });
    expect(at("una coca")).toBeNull();
    expect(at("coca")).toBeNull();
    expect(at("frutas secas")).toBeNull();
    expect(at("100 g de frutas secas")).toBeNull();
    expect(at("cena livianos")).toBeNull();
    // El nombre exacto y el plural siguen valiendo.
    expect(at("un coco")).toEqual({ kind: "alimento", foodId: coco.id, grams: 30 });
    expect(at("2 cocos")).toEqual({ kind: "alimento", foodId: coco.id, grams: 60 });
    expect(at("100 g de frutos secos")).toEqual({ kind: "alimento", foodId: frutos.id, grams: 100 });
    expect(at("cenas livianas")).toMatchObject({ kind: "comida_guardada" });
  });

  it("más de 1.500 g o más de 10 porciones no es atajo: va a Claude y queda sin revisar (H18)", () => {
    const db = testDb();
    const dulce = makeFood(db, { name: "Dulce de leche", defaultServingG: 20 });
    addServing(db, dulce.id, "1 cucharada", 20);
    const at = (text: string) => findShortcut(db, { text, date: DAY, meal: "merienda" });
    const grams = (g: number) => ({ kind: "alimento", foodId: dulce.id, grams: g });
    expect(at("1500 g de dulce de leche")).toEqual(grams(1500));
    expect(at("1501 g de dulce de leche")).toBeNull();
    expect(at("5000 g de dulce de leche")).toBeNull();
    expect(at("dulce de leche 2000 g")).toBeNull();
    expect(at("10 dulces de leche")).toEqual(grams(200));
    expect(at("11 dulces de leche")).toBeNull();
    expect(at("10 cucharadas de dulce de leche")).toEqual(grams(200));
    expect(at("11 cucharadas de dulce de leche")).toBeNull();
    expect(submitFreeText(db, { text: "2000 g de dulce de leche", date: DAY, meal: "merienda" })).toMatchObject({ kind: "claude" });
    expect(listDay(db, DAY)).toEqual([]);
  });

  it("dos con el mismo nombre no son atajo; una comida guardada gana sobre un alimento", () => {
    const db = testDb();
    makeFood(db, { name: "Tarta de verdura", defaultServingG: 150 });
    makeFood(db, { name: "Tarta de verdura", defaultServingG: 180 });
    expect(findShortcut(db, { text: "tarta de verdura", date: DAY, meal: "cena" })).toBeNull();

    const tarta = makeFood(db, { name: "Tarta de jamón", defaultServingG: 150 });
    addEntry(db, { date: AYER, meal: "cena", foodId: tarta.id, grams: 300 });
    const saved = saveMealFromDay(db, { name: "Tarta de jamón", date: AYER, meal: "cena" });
    expect(findShortcut(db, { text: "tarta de jamon", date: DAY, meal: "cena" })).toEqual({ kind: "comida_guardada", savedMealId: saved.id });
  });
});

describe("submitFreeText", () => {
  it("lo mismo que ayer copia a la comida en la que se escribe, con el estado de cada entrada, sin job", () => {
    const db = testDb();
    const arroz = makeFood(db);
    const empanada = makeFood(db, { name: "Empanada", source: "llm" });
    addEntry(db, { date: AYER, meal: "cena", foodId: arroz.id, grams: 150 });
    addEntry(db, { date: AYER, meal: "cena", foodId: empanada.id, grams: 120, status: "sin_revisar" });
    expect(submitFreeText(db, { text: "lo mismo que ayer en la cena", date: DAY, meal: "almuerzo" })).toMatchObject({ kind: "atajo", entries: 2 });
    expect(listDay(db, DAY).map((e) => [e.meal, e.foodName, e.grams, e.status])).toEqual([
      ["almuerzo", "Arroz hervido", 150, "ok"],
      ["almuerzo", "Empanada", 120, "sin_revisar"],
    ]);
    expect(getFood(db, empanada.id)?.verified).toBe(false);
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });

  it("lo mismo que ayer con un texto sin interpretar ayer en esa comida tira el error y no copia nada (H16)", () => {
    const db = testDb();
    const arroz = makeFood(db);
    addEntry(db, { date: AYER, meal: "cena", foodId: arroz.id, grams: 150 });
    const pending = createParseJob(db, { text: "2 empanadas", date: AYER, meal: "cena" });
    const copy = () => submitFreeText(db, { text: "lo mismo que ayer", date: DAY, meal: "cena" });
    expect(copy).toThrow("Ayer en la cena hay un texto sin interpretar");
    for (const status of ["running", "failed"] as const) {
      db.update(llmJobs).set({ status }).where(eq(llmJobs.id, pending.id)).run();
      expect(copy).toThrow("Ayer en la cena hay un texto sin interpretar");
    }
    expect(listDay(db, DAY)).toEqual([]);
    expect(db.select().from(llmJobs).all()).toHaveLength(1);

    // Un texto de otra comida o de otro día no frena la copia, y uno ya interpretado tampoco.
    createParseJob(db, { text: "un yogur", date: AYER, meal: "merienda" });
    createParseJob(db, { text: "una banana", date: DAY, meal: "cena" });
    db.update(llmJobs).set({ status: "done" }).where(eq(llmJobs.id, pending.id)).run();
    expect(copy()).toMatchObject({ kind: "atajo", entries: 1 });
  });

  it("lo mismo que ayer sin nada ayer tira el error y no crea el job", () => {
    const db = testDb();
    expect(() => submitFreeText(db, { text: "lo mismo que ayer", date: DAY, meal: "cena" })).toThrow("No hay nada en la cena de ayer");
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });

  it("una comida guardada y un alimento propio se cargan en ok, en la comida y la fecha del texto", () => {
    const db = testDb();
    const avena = makeFood(db, { name: "Avena", defaultServingG: 40 });
    addEntry(db, { date: AYER, meal: "desayuno", foodId: avena.id, grams: 50 });
    saveMealFromDay(db, { name: "Desayuno de siempre", date: AYER, meal: "desayuno" });
    expect(submitFreeText(db, { text: "desayuno de siempre", date: DAY, meal: "merienda" })).toMatchObject({ kind: "atajo", entries: 1 });
    expect(submitFreeText(db, { text: "avena", date: DAY, meal: "merienda" })).toMatchObject({ kind: "atajo", entries: 1 });
    expect(listDay(db, DAY).map((e) => [e.meal, e.grams, e.status])).toEqual([
      ["merienda", 50, "ok"],
      ["merienda", 40, "ok"],
    ]);
  });

  it("sin atajo crea el job, como antes", () => {
    const db = testDb();
    const outcome = submitFreeText(db, { text: "2 empanadas de carne", date: DAY, meal: "cena" });
    const job = db.select().from(llmJobs).get();
    expect(outcome).toEqual({ kind: "claude", jobId: job?.id });
    expect(job).toMatchObject({ kind: "parse_text", inputText: "2 empanadas de carne", status: "pending" });
    expect(() => submitFreeText(db, { text: "  ", date: DAY, meal: "cena" })).toThrow("Escribí qué comiste");
  });

  it("valida la fecha y la comida antes de buscar", () => {
    const db = testDb();
    expect(() => submitFreeText(db, { text: "lo mismo que ayer", date: "ayer", meal: "cena" })).toThrow("Fecha inválida");
    expect(() => submitFreeText(db, { text: "lo mismo que ayer", date: DAY, meal: "brunch" as Meal })).toThrow("Comida inválida");
  });
});
