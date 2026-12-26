import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { listDay } from "@/diary/entries";
import { getFood, markFoodUsed } from "@/foods/repo";
import { claimNextJob, createParseJob, requeueStaleJobs } from "@/llm/jobs";
import { FakeProvider } from "@/llm/fake-provider";
import { parseTextResult } from "@/llm/parse-result";
import { processParseJob, writtenPart } from "@/llm/process-job";
import { InvalidLlmResponseError, type LlmProvider, type LlmRequest } from "@/llm/provider";
import { CHOOSE_SYSTEM, EXTRACT_SYSTEM } from "@/llm/prompts";
import { foods, llmJobs } from "@/db/schema";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

const DAY = "2026-11-12";

function claimed(db: ReturnType<typeof testDb>, text: string) {
  createParseJob(db, { text, date: DAY, meal: "cena" });
  const job = claimNextJob(db);
  if (!job) throw new Error("no se tomó el job");
  return job;
}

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

const ITEM = {
  texto: "2 bananas", nombre: "banana", cantidad: 2, unidad: "unidad", gramos: 240,
  estimacion_100g: { kcal: 90, proteina: 1, carbohidratos: 22, grasa: 0.3 }, confianza: "alta",
};
const YOGUR = { ...ITEM, texto: "un yogur", nombre: "yogur", cantidad: 1, gramos: 190 };

describe("processParseJob", () => {
  it("con un candidato elegido, carga el alimento de la base con los gramos de la llamada 1, sin revisar", async () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana", kcal: 90, proteinG: 1, carbsG: 22, fatG: 0.3 });
    const job = claimed(db, "2 bananas");
    const result = await processParseJob(db, job, new FakeProvider());
    expect(result).toEqual({ entries: 1, newFoods: 0 });
    expect(listDay(db, DAY)).toMatchObject([{ foodId: banana.id, grams: 100, status: "sin_revisar", llmJobId: job.id, meal: "cena" }]);
    expect(db.select().from(llmJobs).get()?.status).toBe("done");
  });

  it("sin candidato, crea un alimento llm sin verificar con la estimación", async () => {
    const db = testDb();
    const job = claimed(db, "un mate cocido");
    await processParseJob(db, job, new FakeProvider());
    const [entry] = listDay(db, DAY);
    expect(getFood(db, entry.foodId)).toMatchObject({ source: "llm", verified: false, kcal: 100 });
    expect(entry.status).toBe("sin_revisar");
  });

  it("los candidatos salen de la búsqueda por nombre y la llamada 2 los recibe", async () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const provider = scripted({ items: [ITEM] }, { elecciones: [{ item: 0, food_id: banana.id }] });
    await processParseJob(db, claimed(db, "2 bananas"), provider);
    expect(provider.requests.map((r) => r.system)).toEqual([EXTRACT_SYSTEM, CHOOSE_SYSTEM]);
    expect(provider.requests[1].user).toContain(`id ${banana.id}: Banana`);
    expect(listDay(db, DAY)[0]).toMatchObject({ foodId: banana.id, grams: 240 });
  });

  it("si el nombre no encuentra todas sus palabras y el texto sí, los candidatos salen del texto (plan 10)", async () => {
    const db = testDb();
    const pollo = makeFood(db, { name: "Pollo, milanesa" });
    const carne = makeFood(db, { name: "Milanesa de carne" });
    const item = { ...ITEM, texto: "una milanesa de pollo", nombre: "milanesa napolitana" };
    const provider = scripted({ items: [item] }, { elecciones: [{ item: 0, food_id: pollo.id }] });
    await processParseJob(db, claimed(db, "una milanesa de pollo"), provider);
    expect(provider.requests[1].user).toContain(`id ${pollo.id}: Pollo, milanesa`);
    expect(provider.requests[1].user).not.toContain(`id ${carne.id}:`);
  });

  it("si ninguno encuentra todas las palabras, van los parciales del nombre (plan 10)", async () => {
    const db = testDb();
    const tarta = makeFood(db, { name: "Tarta de jamón" });
    const item = { ...ITEM, texto: "una porción de tarta de jamón y queso", nombre: "tarta de jamón y queso" };
    const provider = scripted({ items: [item] }, { elecciones: [{ item: 0, food_id: null }] });
    await processParseJob(db, claimed(db, "una porción de tarta de jamón y queso"), provider);
    expect(provider.requests[1].user).toContain(`id ${tarta.id}: Tarta de jamón`);
    // Claude dijo que no es el mismo: se crea uno estimado, como siempre.
    expect(getFood(db, listDay(db, DAY)[0].foodId)).toMatchObject({ source: "llm", name: "tarta de jamón y queso" });
  });

  it("si el nombre solo encuentra algo corrigiendo un tipeo y el texto encuentra todas las palabras, van los del texto (H21)", async () => {
    const db = testDb();
    const chia = makeFood(db, { name: "Chía, semillas" });
    const panDeQueso = makeFood(db, { name: "Pan de queso" });
    const item = { ...ITEM, texto: "un pan de queso", nombre: "chipa" };
    const provider = scripted({ items: [item] }, { elecciones: [{ item: 0, food_id: panDeQueso.id }] });
    await processParseJob(db, claimed(db, "un pan de queso"), provider);
    expect(provider.requests[1].user).toContain(`id ${panDeQueso.id}: Pan de queso`);
    expect(provider.requests[1].user).not.toContain(`id ${chia.id}:`);
  });

  it("si nada más aparece, lo corregido del nombre va igual: Claude puede responder null (H21)", async () => {
    const db = testDb();
    const chia = makeFood(db, { name: "Chía, semillas" });
    const item = { ...ITEM, texto: "una chipa", nombre: "chipa" };
    const provider = scripted({ items: [item] }, { elecciones: [{ item: 0, food_id: null }] });
    await processParseJob(db, claimed(db, "una chipa"), provider);
    expect(provider.requests[1].user).toContain(`id ${chia.id}: Chía, semillas`);
  });

  it("con dos palabras, lo que tiene una sola no llega a Claude (H24)", async () => {
    const db = testDb();
    makeFood(db, { name: "Banana" });
    makeFood(db, { name: "Pan de banana" });
    const item = { ...ITEM, texto: "un licuado de banana", nombre: "licuado de banana" };
    const provider = scripted({ items: [item] }, { elecciones: [{ item: 0, food_id: null }] });
    await processParseJob(db, claimed(db, "un licuado de banana"), provider);
    expect(provider.requests[1].user).toContain("(sin candidatos: respondé null)");
    expect(provider.requests[1].user).not.toMatch(/- id \d+:/);
  });

  it("un id que no está entre los candidatos de ese ítem no vale: reintenta y, si sigue, falla", async () => {
    const db = testDb();
    makeFood(db, { name: "Banana" });
    const otro = makeFood(db, { name: "Arroz" });
    const provider = scripted(
      { items: [ITEM] },
      { elecciones: [{ item: 0, food_id: otro.id }] },
      { elecciones: [{ item: 0, food_id: otro.id }] },
    );
    await expect(processParseJob(db, claimed(db, "2 bananas"), provider)).rejects.toThrow(InvalidLlmResponseError);
    expect(listDay(db, DAY)).toEqual([]);
  });

  it("si la llamada 1 no valida, reintenta una vez con el error y sigue", async () => {
    const db = testDb();
    const provider = scripted({ items: [] }, { items: [ITEM] }, { elecciones: [{ item: 0, food_id: null }] });
    await processParseJob(db, claimed(db, "2 bananas"), provider);
    expect(provider.requests[1].user).toMatch(/no valid/i);
    expect(listDay(db, DAY)).toHaveLength(1);
  });

  it("si la llamada 1 no valida dos veces, tira InvalidLlmResponseError y no carga nada", async () => {
    const db = testDb();
    await expect(processParseJob(db, claimed(db, "fallar"), new FakeProvider())).rejects.toThrow(InvalidLlmResponseError);
    expect(listDay(db, DAY)).toEqual([]);
  });

  it("un error del proveedor sale tal cual (el worker decide el reintento)", async () => {
    const db = testDb();
    const provider: LlmProvider = { name: "x", complete: vi.fn(async () => { throw new Error("timeout"); }) };
    await expect(processParseJob(db, claimed(db, "2 bananas"), provider)).rejects.toThrow("timeout");
  });

  it("si faltan elecciones para algún ítem, cuenta como respuesta inválida", async () => {
    const db = testDb();
    const provider = scripted(
      { items: [ITEM, { ...ITEM, texto: "un yogur", nombre: "yogur" }] },
      { elecciones: [{ item: 0, food_id: null }] },
      { elecciones: [{ item: 0, food_id: null }] },
    );
    await expect(processParseJob(db, claimed(db, "2 bananas y un yogur"), provider)).rejects.toThrow(InvalidLlmResponseError);
  });

  it("el ítem 0 no puede elegir el candidato del ítem 1", async () => {
    const db = testDb();
    makeFood(db, { name: "Banana" });
    const yogur = makeFood(db, { name: "Yogur" });
    const wrong = { elecciones: [{ item: 0, food_id: yogur.id }, { item: 1, food_id: yogur.id }] };
    const provider = scripted({ items: [ITEM, YOGUR] }, wrong, wrong);
    await expect(processParseJob(db, claimed(db, "2 bananas y un yogur"), provider)).rejects.toThrow(InvalidLlmResponseError);
    expect(provider.requests[2].user).toMatch(new RegExp(`el id ${yogur.id} no es candidato del ítem 0`));
    expect(listDay(db, DAY)).toEqual([]);
  });

  it("dos elecciones para el mismo ítem, o elecciones de más, no valen", async () => {
    const db = testDb();
    const twice = { elecciones: [{ item: 0, food_id: null }, { item: 0, food_id: null }] };
    const p1 = scripted({ items: [ITEM, YOGUR] }, twice, twice);
    await expect(processParseJob(db, claimed(db, "2 bananas y un yogur"), p1)).rejects.toThrow(InvalidLlmResponseError);
    const extra = { elecciones: [{ item: 0, food_id: null }, { item: 3, food_id: null }] };
    const p2 = scripted({ items: [ITEM] }, extra, extra);
    await expect(processParseJob(db, claimed(db, "2 bananas"), p2)).rejects.toThrow(InvalidLlmResponseError);
    expect(listDay(db, DAY)).toEqual([]);
  });

  it("las elecciones en otro orden se aplican a su ítem", async () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const yogur = makeFood(db, { name: "Yogur" });
    const provider = scripted({ items: [ITEM, YOGUR] }, { elecciones: [{ item: 1, food_id: yogur.id }, { item: 0, food_id: banana.id }] });
    await processParseJob(db, claimed(db, "2 bananas y un yogur"), provider);
    expect(listDay(db, DAY).map((e) => [e.foodId, e.grams])).toEqual([
      [banana.id, 240],
      [yogur.id, 190],
    ]);
  });

  it("dos ítems sin candidato con el mismo nombre comparten un solo alimento nuevo", async () => {
    const db = testDb();
    const provider = scripted(
      { items: [{ ...ITEM, nombre: "Mate cocido", gramos: 200 }, YOGUR, { ...ITEM, nombre: " mate COCIDO ", gramos: 250 }] },
      { elecciones: [0, 1, 2].map((item) => ({ item, food_id: null })) },
    );
    expect(await processParseJob(db, claimed(db, "un mate cocido, un yogur y otro mate cocido"), provider)).toEqual({ entries: 3, newFoods: 2 });
    const entries = listDay(db, DAY);
    expect(entries.map((e) => e.grams)).toEqual([200, 190, 250]);
    expect(entries[0].foodId).toBe(entries[2].foodId);
    expect(entries[1].foodId).not.toBe(entries[0].foodId);
    expect(db.select().from(foods).all()).toHaveLength(2);
  });

  it("si un ítem rompe al cargar, no queda nada a medias: ni entradas ni alimentos, y el job sigue running", async () => {
    const db = testDb();
    const yogur = makeFood(db, { name: "Yogur" });
    const job = claimed(db, "un mate cocido y un yogur");
    const provider: LlmProvider = {
      name: "borra",
      async complete(request) {
        if (request.system === EXTRACT_SYSTEM) return { items: [{ ...ITEM, nombre: "mate cocido" }, YOGUR] };
        // Mientras el modelo elige, el alimento elegido para el segundo ítem desaparece: addEntry tira a mitad de camino.
        db.delete(foods).where(eq(foods.id, yogur.id)).run();
        return { elecciones: [{ item: 0, food_id: null }, { item: 1, food_id: yogur.id }] };
      },
    };
    await expect(processParseJob(db, job, provider)).rejects.toThrow(`Alimento ${yogur.id} inexistente`);
    expect(listDay(db, DAY)).toEqual([]);
    expect(db.select().from(foods).all()).toEqual([]);
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "running", attempts: 1, resultJson: null });
  });

  it("con el lease de una toma anterior (el job volvió a la cola y lo tomaron de nuevo), tira y no deja entradas", async () => {
    const db = testDb();
    const old = claimed(db, "un mate cocido");
    requeueStaleJobs(db, new Date(), 0);
    expect(claimNextJob(db)?.attempts).toBe(2);
    await expect(processParseJob(db, old, new FakeProvider())).rejects.toThrow(`El job ${old.id} ya no es de este worker`);
    expect(listDay(db, DAY)).toEqual([]);
    expect(db.select().from(foods).all()).toEqual([]);
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "running", attempts: 2 });
  });
});

describe("processParseJob, plan 9", () => {
  it("guarda en el job lo que leyó Claude para cada entrada", async () => {
    const db = testDb();
    const banana = makeFood(db, { name: "Banana" });
    const provider = scripted({ items: [ITEM, YOGUR] }, { elecciones: [{ item: 0, food_id: banana.id }, { item: 1, food_id: null }] });
    await processParseJob(db, claimed(db, "2 bananas y un yogur"), provider);
    const [first, second] = listDay(db, DAY);
    expect(parseTextResult(db.select().from(llmJobs).get()?.resultJson ?? null)).toEqual({
      entries: 2,
      newFoods: 1,
      items: [
        { entryId: first.id, texto: "2 bananas", nombre: "banana" },
        { entryId: second.id, texto: "un yogur", nombre: "yogur" },
      ],
    });
  });

  it("los candidatos que contradicen el texto no llegan a la llamada 2", async () => {
    const db = testDb();
    const crudo = makeFood(db, { name: "Arroz, grano, blanco, pulido, crudo", source: "argenfoods", sourceRef: "Cereales-1" });
    const hervido = makeFood(db, { name: "Arroz, grano, blanco, pulido, hervido", source: "argenfoods", sourceRef: "Cereales-2" });
    const provider = scripted(
      { items: [{ ...ITEM, texto: "una taza de arroz hervido", nombre: "arroz" }] },
      { elecciones: [{ item: 0, food_id: hervido.id }] },
    );
    await processParseJob(db, claimed(db, "una taza de arroz hervido"), provider);
    expect(provider.requests[1].user).toContain(`id ${hervido.id}:`);
    expect(provider.requests[1].user).not.toContain(`id ${crudo.id}:`);
  });

  it("deja hasta 5 candidatos después de sacar los que contradicen", async () => {
    const db = testDb();
    // Los crudos son los más usados: sin el filtro serían los 5 primeros.
    for (let i = 1; i <= 6; i++) markFoodUsed(db, makeFood(db, { name: `Arroz crudo ${i}` }).id, "2026-11-10T12:00:00.000Z");
    const hervidos = Array.from({ length: 6 }, (_, i) => makeFood(db, { name: `Arroz hervido ${i + 1}` }));
    const provider = scripted({ items: [{ ...ITEM, texto: "arroz hervido", nombre: "arroz" }] }, { elecciones: [{ item: 0, food_id: null }] });
    await processParseJob(db, claimed(db, "arroz hervido"), provider);
    const ids = [...provider.requests[1].user.matchAll(/- id (\d+):/g)].map((m) => Number(m[1]));
    expect(ids).toHaveLength(5);
    expect(ids.every((id) => hervidos.some((f) => f.id === id))).toBe(true);
  });

  it("guarda el pedazo de Claude solo si está en el texto; si no, el texto entero (H19)", async () => {
    const db = testDb();
    const provider = scripted(
      { items: [{ ...ITEM, texto: "2 BANANAS" }, { ...YOGUR, texto: "un yogur bebible de frutilla" }] },
      { elecciones: [{ item: 0, food_id: null }, { item: 1, food_id: null }] },
    );
    await processParseJob(db, claimed(db, "2 bananas y un yogur"), provider);
    const items = parseTextResult(db.select().from(llmJobs).get()?.resultJson ?? null)?.items ?? [];
    expect(items.map((i) => i.texto)).toEqual(["2 BANANAS", "2 bananas y un yogur"]);
  });

  it("writtenPart: sin importar tildes, mayúsculas ni espacios; vacío o inventado, el texto entero", () => {
    const input = "Café con  leche y 2 medialunas";
    expect(writtenPart("cafe con leche", input)).toBe("cafe con leche");
    expect(writtenPart(" 2   Medialunas ", input)).toBe(" 2   Medialunas ");
    expect(writtenPart("3 medialunas", input)).toBe(input);
    expect(writtenPart("un café con leche", input)).toBe(input);
    expect(writtenPart("  ", input)).toBe(input);
  });

  it("si no queda ningún candidato, el ítem va sin candidatos y Claude estima", async () => {
    const db = testDb();
    makeFood(db, { name: "Arroz, grano, blanco, pulido, crudo", source: "argenfoods", sourceRef: "Cereales-1" });
    const provider = scripted({ items: [{ ...ITEM, texto: "arroz hervido", nombre: "arroz" }] }, { elecciones: [{ item: 0, food_id: null }] });
    await processParseJob(db, claimed(db, "arroz hervido"), provider);
    expect(provider.requests[1].user).toContain("(sin candidatos: respondé null)");
    expect(getFood(db, listDay(db, DAY)[0].foodId)).toMatchObject({ source: "llm", name: "arroz" });
  });
});
