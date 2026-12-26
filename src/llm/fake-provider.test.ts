import { describe, expect, it } from "vitest";
import { FakeProvider } from "@/llm/fake-provider";
import { buildGoalsChatMessage, GOALS_CHAT_SYSTEM, goalsChatReplySchema, toGoalsChatResult } from "@/llm/goals-chat-reply";
import { claimNextJob, createParseJob, failOwnedJob, retryJob } from "@/llm/jobs";
import { LABEL_SYSTEM, LABEL_USER, labelSchema, toLabelValues } from "@/llm/label-reading";
import { processParseJob } from "@/llm/process-job";
import {
  buildChooseMessage, buildExtractMessage, buildSuggestMessage, buildSummaryMessage, CHOOSE_SYSTEM, EXTRACT_SYSTEM, SUGGEST_SYSTEM, SUMMARY_SYSTEM,
} from "@/llm/prompts";
import { InvalidLlmResponseError } from "@/llm/provider";
import { chooseSchema, extractSchema, suggestSchema, summarySchema } from "@/llm/schemas";
import { inventedNumbers } from "@/llm/weekly-summary";
import { bodyNumbers } from "@/nutrition/body";
import { testDb } from "@/test/db";
import { WEEK_STATS } from "@/test/factories";

describe("FakeProvider", () => {
  it("extrae un ítem por cada parte separada por 'y' o coma, con respuestas que validan", async () => {
    const result = extractSchema.parse(
      await new FakeProvider().complete({ system: EXTRACT_SYSTEM, user: buildExtractMessage("2 bananas y un yogur"), jsonSchema: {} }),
    );
    expect(result.items.map((i) => i.nombre)).toEqual(["banana", "yogur"]);
  });

  it("elige el primer candidato cuyo nombre contiene el del ítem, o null", async () => {
    const user = buildChooseMessage([
      { index: 0, nombre: "banana", texto: "2 bananas", candidates: [{ id: 3, name: "Banana", source: "custom" }] },
      { index: 1, nombre: "yogur", texto: "un yogur", candidates: [{ id: 4, name: "Arroz", source: "custom" }] },
    ]);
    const result = chooseSchema.parse(await new FakeProvider().complete({ system: CHOOSE_SYSTEM, user, jsonSchema: {} }));
    expect(result.elecciones).toEqual([
      { item: 0, food_id: 3 },
      { item: 1, food_id: null },
    ]);
  });

  it("con 'fallar' en el texto devuelve algo que no valida, para probar los fallos", async () => {
    const raw = await new FakeProvider().complete({ system: EXTRACT_SYSTEM, user: buildExtractMessage("fallar"), jsonSchema: {} });
    expect(extractSchema.safeParse(raw).success).toBe(false);
  });

  it("con 'falla una vez', las dos primeras extracciones de ese texto no validan y desde la tercera sí (por instancia)", async () => {
    const provider = new FakeProvider();
    const extract = (text: string, p = provider) => p.complete({ system: EXTRACT_SYSTEM, user: buildExtractMessage(text), jsonSchema: {} });
    const valid = async (text: string, p = provider) => extractSchema.safeParse(await extract(text, p)).success;
    const text = "un mate que falla una vez";
    expect(await valid(text)).toBe(false);
    expect(await valid(text)).toBe(false);
    expect(await valid("otro mate que falla una vez")).toBe(false); // otro texto cuenta aparte
    expect(await valid(text)).toBe(true);
    expect(await valid(text)).toBe(true);
    expect(await valid(text, new FakeProvider())).toBe(false); // otra instancia empieza de cero
    expect(await valid("2 bananas")).toBe(true);
  });

  it("el job con 'falla una vez' falla en su primer intento y sale bien al reintentarlo", async () => {
    const db = testDb();
    const provider = new FakeProvider();
    createParseJob(db, { text: "un mate que falla una vez", date: "2026-11-12", meal: "cena" });
    const first = claimNextJob(db)!;
    await expect(processParseJob(db, first, provider)).rejects.toThrow(InvalidLlmResponseError);
    failOwnedJob(db, first, "no validó");
    expect(retryJob(db, first.id)).toBe(true);
    expect(await processParseJob(db, claimNextJob(db)!, provider)).toEqual({ entries: 1, newFoods: 1 });
  });
});

describe("FakeProvider, sugerencias", () => {
  const candidate = (id: number, name: string) => ({ id, name, kcal: 100, proteinG: 5, carbsG: 15, fatG: 2, servingG: null });
  const remaining = { kcal: 600, proteinG: 40, carbsG: 60, fatG: 20 };

  it("dos opciones con los dos primeros candidatos (los más usados), que validan", async () => {
    const user = buildSuggestMessage({ meal: "cena", remaining, candidates: [candidate(3, "Banana"), candidate(4, "Yogur")], savedMeals: [] });
    const result = suggestSchema.parse(await new FakeProvider().complete({ system: SUGGEST_SYSTEM, user, jsonSchema: {} }));
    expect(result.opciones.map((o) => o.items)).toEqual([[{ food_id: 3, gramos: 100 }], [{ food_id: 4, gramos: 150 }]]);
  });

  it("con un solo candidato, las dos opciones lo usan", async () => {
    const user = buildSuggestMessage({ meal: "cena", remaining, candidates: [candidate(3, "Banana")], savedMeals: [] });
    const result = suggestSchema.parse(await new FakeProvider().complete({ system: SUGGEST_SYSTEM, user, jsonSchema: {} }));
    expect(result.opciones.map((o) => o.items[0].food_id)).toEqual([3, 3]);
  });
});

describe("FakeProvider, resumen", () => {
  it("un texto con los días registrados, sin cifras que no estén en el mensaje", async () => {
    const user = buildSummaryMessage(WEEK_STATS);
    const { texto } = summarySchema.parse(await new FakeProvider().complete({ system: SUMMARY_SYSTEM, user, jsonSchema: {} }));
    expect(texto).toContain("5 de 7 días");
    expect(inventedNumbers(texto, user)).toEqual([]);
  });
});

describe("FakeProvider con una etiqueta (plan 7)", () => {
  const image = (length: number) => ({ mediaType: "image/jpeg" as const, base64: "A".repeat(length) });
  const read = (provider: FakeProvider, length?: number) =>
    provider.complete({
      system: LABEL_SYSTEM,
      user: LABEL_USER,
      jsonSchema: {},
      ...(length === undefined ? {} : { image: image(length) }),
    });

  it("una foto normal da la barrita de prueba por porción, que la app pasa a 452 kcal por 100 g", async () => {
    const reading = labelSchema.parse(await read(new FakeProvider(), 10_000));
    expect(reading.legible && toLabelValues(reading)).toEqual({
      name: "Barrita de prueba", brand: "Marca Foto", servingG: 25, kcal: 452, proteinG: 6, carbsG: 60, fatG: 20,
    });
  });

  it("una foto chica, o sin foto, no se puede leer", async () => {
    expect(await read(new FakeProvider(), 100)).toEqual({ legible: false });
    expect(await read(new FakeProvider())).toEqual({ legible: false });
  });

  it("tarda lo que se le pide (los E2E usan 1,5 s)", async () => {
    const start = Date.now();
    await read(new FakeProvider({ labelDelayMs: 100 }), 10_000);
    expect(Date.now() - start).toBeGreaterThanOrEqual(90);
  });
});

describe("FakeProvider con el asistente de metas (plan 8)", () => {
  const numbers = bodyNumbers({
    sex: "hombre", birthDate: "1990-05-20", heightCm: 178, activityLevel: "moderada", objective: "bajar_suave", weightKg: 82.5, today: "2026-11-13",
  });
  const ask = (history: { text: string; result: null }[], text: string) =>
    new FakeProvider().complete({
      system: GOALS_CHAT_SYSTEM,
      user: buildGoalsChatMessage({ numbers, current: null, history, text, turn: history.length + 1, maxTurns: 12 }),
      jsonSchema: {},
    });

  it("al primer mensaje, una pregunta con dos opciones", async () => {
    const reply = goalsChatReplySchema.parse(await ask([], "Bajar de peso"));
    expect(reply).toMatchObject({ pregunta: { opciones: ["Tranqui", "Más rápido"] }, propuesta: null, consultar: false });
  });

  it("desde el segundo, la calculadora para bajar, que pasa los controles del código", async () => {
    const reply = goalsChatReplySchema.parse(await ask([{ text: "Bajar de peso", result: null }], "Tranqui"));
    const c = numbers.byObjective.bajar;
    expect(reply.propuesta).toEqual({ objetivo: "bajar", kcal: c.kcal, proteina_g: c.proteinG, grasa_g: c.fatG, agua_ml: c.waterMl });
    expect(toGoalsChatResult(reply, numbers)).toMatchObject({ result: { proposal: { objective: "bajar", carbsG: c.carbsG } } });
  });
});
