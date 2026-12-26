import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { foods, llmJobs } from "@/db/schema";
import { addEntry, listDay } from "@/diary/entries";
import { saveMealFromDay } from "@/diary/saved-meals";
import { FakeProvider } from "@/llm/fake-provider";
import { claimNextJob, createParseJob } from "@/llm/jobs";
import { SUGGEST_SYSTEM } from "@/llm/prompts";
import { InvalidLlmResponseError, type LlmProvider, type LlmRequest } from "@/llm/provider";
import {
  applySuggestion, createSuggestJob, deleteStaleSuggestJobs, discardSuggestion, getSuggestJob, parseSuggestionResult, processSuggestJob,
  suggestionCandidates,
} from "@/llm/suggest";
import { saveGoals } from "@/profile/service";
import { testDb } from "@/test/db";
import { makeFood, makeSuggestion } from "@/test/factories";

const DAY = "2026-11-12";
/** Jueves 12, 20:00 en Argentina: toca la cena. */
const NOW = new Date("2026-11-12T23:00:00.000Z");
const GOALS = { effectiveFrom: "2026-11-01", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60, waterMl: 2500, source: "manual" as const };

/** Proveedor que responde en orden lo que se le pasa, y registra los pedidos. */
function scripted(...answers: unknown[]): LlmProvider & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  return {
    name: "scripted",
    requests,
    async complete(request) {
      requests.push(request);
      if (answers.length === 0) throw new Error("sin respuestas");
      return answers.shift();
    },
  };
}

const neverCalled: LlmProvider = {
  name: "x",
  complete: async () => {
    throw new Error("no se tenía que llamar a Claude");
  },
};

/** Metas, dos alimentos ya usados (los candidatos) y 300 g de arroz hoy: 390 kcal. */
function setup() {
  const db = testDb();
  saveGoals(db, GOALS);
  const pollo = makeFood(db, { name: "Pollo a la plancha", kcal: 160, proteinG: 30, carbsG: 0, fatG: 4 });
  const arroz = makeFood(db, { name: "Arroz hervido", kcal: 130, proteinG: 2.5, carbsG: 28, fatG: 0.5 });
  addEntry(db, { date: "2026-11-11", meal: "cena", foodId: pollo.id, grams: 200, now: "2026-11-11T23:00:00.000Z" });
  addEntry(db, { date: DAY, meal: "almuerzo", foodId: arroz.id, grams: 300, now: "2026-11-12T16:00:00.000Z" });
  return { db, pollo, arroz };
}

function claimed(db: ReturnType<typeof testDb>) {
  createSuggestJob(db, { date: DAY, now: NOW });
  const job = claimNextJob(db, NOW);
  if (!job) throw new Error("no se tomó el job");
  return job;
}

describe("createSuggestJob", () => {
  it("crea una sugerencia para hoy, con la comida que toca por la hora", () => {
    const { db } = setup();
    expect(createSuggestJob(db, { date: DAY, now: NOW })).toMatchObject({ kind: "suggest", date: DAY, meal: "cena", status: "pending", inputText: "" });
    expect(getSuggestJob(db, DAY)?.kind).toBe("suggest");
  });

  it("solo hoy, con metas, con kcal por delante y una por día", () => {
    const { db } = setup();
    expect(() => createSuggestJob(db, { date: "2026-11-11", now: NOW })).toThrow("Las sugerencias son solo para hoy");
    createSuggestJob(db, { date: DAY, now: NOW });
    expect(() => createSuggestJob(db, { date: DAY, now: NOW })).toThrow("Ya pediste opciones para hoy: descartalas para pedir otras");
    expect(() => createSuggestJob(testDb(), { date: DAY, now: NOW })).toThrow("Definí tus metas para pedir sugerencias");
    const full = setup();
    const torta = makeFood(full.db, { name: "Torta", kcal: 500 });
    addEntry(full.db, { date: DAY, meal: "merienda", foodId: torta.id, grams: 400 }); // 2000 kcal más
    expect(() => createSuggestJob(full.db, { date: DAY, now: NOW })).toThrow("Ya llegaste a la meta de hoy");
  });
});

describe("suggestionCandidates", () => {
  it("frecuentes, recientes y lo de las comidas guardadas, sin repetir y solo verificados", () => {
    const { db, pollo, arroz } = setup();
    const empanada = makeFood(db, { name: "Empanada estimada", source: "llm" }); // una estimación sin revisar
    addEntry(db, { date: "2026-11-10", meal: "cena", foodId: empanada.id, grams: 120, status: "sin_revisar" });
    makeFood(db, { name: "Lenteja nunca usada" });
    saveMealFromDay(db, { name: "Cena de ayer", date: "2026-11-11", meal: "cena" });
    const { foods: candidates, savedMeals } = suggestionCandidates(db);
    expect(candidates.map((f) => f.id)).toEqual([arroz.id, pollo.id]);
    expect(savedMeals).toEqual([{ name: "Cena de ayer", items: [{ id: pollo.id, name: "Pollo a la plancha", grams: 200 }] }]);
  });
});

describe("processSuggestJob", () => {
  it("Claude elige entre los candidatos y el código calcula los totales con la base", async () => {
    const { db, pollo, arroz } = setup();
    const job = claimed(db);
    expect(await processSuggestJob(db, job, new FakeProvider(), NOW)).toEqual({ expired: false, options: 2, calledClaude: true });
    const saved = db.select().from(llmJobs).where(eq(llmJobs.id, job.id)).get();
    expect(saved?.status).toBe("done");
    expect(parseSuggestionResult(saved?.resultJson ?? null)).toEqual({
      remaining: { kcal: 1610, proteinG: 142, carbsG: 116, fatG: 58 },
      options: [
        {
          title: "Algo liviano",
          items: [{ foodId: arroz.id, name: "Arroz hervido", grams: 100 }],
          totals: { kcal: 130, proteinG: 2.5, carbsG: 28, fatG: 0.5 },
        },
        {
          title: "Algo con más proteína",
          items: [{ foodId: pollo.id, name: "Pollo a la plancha", grams: 150 }],
          totals: { kcal: 240, proteinG: 45, carbsG: 0, fatG: 6 },
        },
      ],
    });
  });

  it("el mensaje lleva lo que falta y los candidatos; los gramos se redondean y los totales salen de la base", async () => {
    const { db, arroz } = setup();
    const provider = scripted({
      opciones: [
        { titulo: "Arroz", items: [{ food_id: arroz.id, gramos: 200.4 }] },
        { titulo: "Más arroz", items: [{ food_id: arroz.id, gramos: 250 }] },
      ],
    });
    await processSuggestJob(db, claimed(db), provider, NOW);
    expect(provider.requests[0].system).toBe(SUGGEST_SYSTEM);
    expect(provider.requests[0].user).toContain("Faltan: 1610 kcal");
    expect(provider.requests[0].user).toContain(`- id ${arroz.id}: Arroz hervido`);
    const result = parseSuggestionResult(getSuggestJob(db, DAY)?.resultJson ?? null);
    expect(result?.options[0]).toMatchObject({ items: [{ grams: 200 }], totals: { kcal: 260 } });
  });

  it("un id que no es candidato no vale: reintenta con el error y, si sigue, falla sin completar el job", async () => {
    const { db, arroz } = setup();
    const bad = {
      opciones: [
        { titulo: "Inventado", items: [{ food_id: 999, gramos: 100 }] },
        { titulo: "Arroz", items: [{ food_id: arroz.id, gramos: 100 }] },
      ],
    };
    const provider = scripted(bad, bad);
    await expect(processSuggestJob(db, claimed(db), provider, NOW)).rejects.toThrow(InvalidLlmResponseError);
    expect(provider.requests[1].user).toContain("el id 999 de la opción 1 no está en la lista");
    expect(getSuggestJob(db, DAY)?.status).toBe("running");
  });

  it("un alimento repetido en una opción también se reintenta", async () => {
    const { db, arroz, pollo } = setup();
    const provider = scripted(
      {
        opciones: [
          { titulo: "Doble", items: [{ food_id: arroz.id, gramos: 100 }, { food_id: arroz.id, gramos: 50 }] },
          { titulo: "Pollo", items: [{ food_id: pollo.id, gramos: 100 }] },
        ],
      },
      {
        opciones: [
          { titulo: "Arroz", items: [{ food_id: arroz.id, gramos: 150 }] },
          { titulo: "Pollo", items: [{ food_id: pollo.id, gramos: 100 }] },
        ],
      },
    );
    expect(await processSuggestJob(db, claimed(db), provider, NOW)).toEqual({ expired: false, options: 2, calledClaude: true });
    expect(provider.requests[1].user).toContain("la opción 1 repite un alimento");
  });

  it("una sugerencia de un día que ya pasó se borra sin llamar a Claude", async () => {
    const { db } = setup();
    const job = claimed(db);
    expect(await processSuggestJob(db, job, neverCalled, new Date("2026-11-13T12:00:00.000Z"))).toEqual({
      expired: true, options: 0, calledClaude: false,
    });
    expect(db.select().from(llmJobs).all()).toEqual([]);
  });

  it("sin alimentos usados no hay candidatos: no llama a Claude y lo deja dicho", async () => {
    const db = testDb();
    saveGoals(db, GOALS);
    expect(await processSuggestJob(db, claimed(db), neverCalled, NOW)).toEqual({ expired: false, options: 0, calledClaude: false });
    expect(parseSuggestionResult(getSuggestJob(db, DAY)?.resultJson ?? null)).toEqual({
      remaining: { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60 },
      options: [],
      reason: "sin_candidatos",
    });
  });

  it("si la meta se cumplió mientras la sugerencia esperaba, termina sin llamar a Claude y lo deja dicho", async () => {
    const { db, pollo } = setup();
    const job = claimed(db);
    // La cena que se cargó mientras tanto: 390 kcal de arroz + 1.760 de pollo pasan los 2.000 de la meta.
    addEntry(db, { date: DAY, meal: "cena", foodId: pollo.id, grams: 1100 });
    expect(await processSuggestJob(db, job, neverCalled, NOW)).toEqual({ expired: false, options: 0, calledClaude: false });
    const saved = getSuggestJob(db, DAY);
    expect(saved?.status).toBe("done");
    expect(parseSuggestionResult(saved?.resultJson ?? null)).toMatchObject({ remaining: { kcal: 0 }, options: [], reason: "meta_cumplida" });
  });
});

describe("cargar, descartar y limpiar", () => {
  it("Cargar suma entradas en ok a la comida y el día de la sugerencia, y la borra", () => {
    const { db, pollo } = setup();
    const job = makeSuggestion(db, { date: DAY, meal: "cena", foodId: pollo.id, name: "Pollo a la plancha", grams: 150 });
    expect(applySuggestion(db, { jobId: job.id, option: 0 })).toMatchObject([
      { date: DAY, meal: "cena", foodId: pollo.id, grams: 150, kcal: 240, status: "ok", llmJobId: null },
    ]);
    expect(getSuggestJob(db, DAY)).toBeUndefined();
    expect(() => applySuggestion(db, { jobId: job.id, option: 0 })).toThrow("Esas opciones ya no están");
  });

  it("una opción que no existe o un alimento borrado no cargan nada", () => {
    const { db } = setup();
    const efimero = makeFood(db, { name: "Efímero" });
    const job = makeSuggestion(db, { date: DAY, foodId: efimero.id });
    expect(() => applySuggestion(db, { jobId: job.id, option: 2 })).toThrow("Esa opción no existe");
    db.delete(foods).where(eq(foods.id, efimero.id)).run();
    expect(() => applySuggestion(db, { jobId: job.id, option: 0 })).toThrow("Un alimento de esa opción ya no existe");
    expect(listDay(db, DAY).map((e) => e.meal)).toEqual(["almuerzo"]);
  });

  it("si un alimento cambió desde que se armó la opción, no carga nada: las kcal no son las que mostró la tarjeta", () => {
    const { db, pollo } = setup();
    const job = makeSuggestion(db, { date: DAY, meal: "cena", foodId: pollo.id, grams: 150 }); // 240 kcal
    db.update(foods).set({ kcal: 200 }).where(eq(foods.id, pollo.id)).run(); // ahora serían 300
    expect(() => applySuggestion(db, { jobId: job.id, option: 0 })).toThrow("Cambió un alimento de esa opción: descartá las opciones y pedí otras");
    expect(listDay(db, DAY).map((e) => e.meal)).toEqual(["almuerzo"]);
    expect(getSuggestJob(db, DAY)?.id).toBe(job.id);
    // Hasta 1 kcal de diferencia es redondeo: carga con los valores de ahora.
    db.update(foods).set({ kcal: 160.5 }).where(eq(foods.id, pollo.id)).run(); // 240,8 kcal
    expect(applySuggestion(db, { jobId: job.id, option: 0 })).toMatchObject([{ foodId: pollo.id, grams: 150, kcal: 240.8 }]);
  });

  it("una sugerencia que todavía no está lista no se carga", () => {
    const { db } = setup();
    const job = createSuggestJob(db, { date: DAY, now: NOW });
    expect(() => applySuggestion(db, { jobId: job.id, option: 0 })).toThrow("Esas opciones ya no están");
  });

  it("Descartar borra la lista, la fallada o la que espera; nunca la que corre (salvo huérfana) ni otro tipo de job", () => {
    const { db, arroz } = setup();
    const done = makeSuggestion(db, { date: DAY, foodId: arroz.id });
    expect(discardSuggestion(db, done.id, NOW)).toBe("discarded");
    expect(discardSuggestion(db, done.id, NOW)).toBe("missing");
    const running = claimed(db);
    expect(discardSuggestion(db, running.id, NOW)).toBe("running");
    expect(discardSuggestion(db, running.id, new Date(NOW.getTime() + 16 * 60_000))).toBe("discarded");
    const text = createParseJob(db, { text: "pan", date: DAY, meal: "cena" });
    expect(discardSuggestion(db, text.id, NOW)).toBe("missing");
    expect(db.select({ id: llmJobs.id }).from(llmJobs).all()).toEqual([{ id: text.id }]);
  });

  it("la limpieza diaria borra las sugerencias de días anteriores", () => {
    const { db, arroz } = setup();
    makeSuggestion(db, { date: "2026-11-11", foodId: arroz.id });
    const today = makeSuggestion(db, { date: DAY, foodId: arroz.id });
    expect(deleteStaleSuggestJobs(db, DAY)).toBe(1);
    expect(db.select({ id: llmJobs.id }).from(llmJobs).all()).toEqual([{ id: today.id }]);
  });
});
