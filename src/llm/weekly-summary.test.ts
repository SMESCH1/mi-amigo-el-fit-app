import { describe, expect, it } from "vitest";
import { llmJobs } from "@/db/schema";
import { addEntry } from "@/diary/entries";
import { FakeProvider } from "@/llm/fake-provider";
import { claimNextJob, completeJob, failJob } from "@/llm/jobs";
import { SUMMARY_SYSTEM } from "@/llm/prompts";
import { TransientLlmError, type LlmProvider, type LlmRequest } from "@/llm/provider";
import {
  createWeeklySummaryJob, failedWeeklySummaryJob, inventedNumbers, numbersIn, processWeeklySummaryJob, summaryTextProblem, WEEKLY_SUMMARY_MEAL,
} from "@/llm/weekly-summary";
import { latestWeeklySummary } from "@/summary/weekly-stats";
import { testDb } from "@/test/db";
import { makeFood } from "@/test/factories";

const WEEK = "2026-11-02";
/** Lunes 9, 08:00 en Argentina. */
const NOW = new Date("2026-11-09T11:00:00.000Z");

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

function claimed(db: ReturnType<typeof testDb>) {
  createWeeklySummaryJob(db, WEEK, NOW);
  const job = claimNextJob(db, NOW);
  if (!job) throw new Error("no se tomó el job");
  return job;
}

/** Dos días registrados en la semana: 1000 y 800 kcal. */
function withEntries(db: ReturnType<typeof testDb>) {
  const food = makeFood(db);
  addEntry(db, { date: "2026-11-03", meal: "almuerzo", foodId: food.id, grams: 1000 });
  addEntry(db, { date: "2026-11-05", meal: "cena", foodId: food.id, grams: 800 });
}

describe("cifras", () => {
  it("lee números en es-AR: miles con punto y decimales con coma", () => {
    expect(numbersIn("Promedio 1.950 kcal, peso 82,5 kg; 3 de 7 días y 1.950,5.")).toEqual([1950, 82.5, 3, 7, 1950.5]);
    expect(numbersIn("82.5 y 1950")).toEqual([82.5, 1950]);
  });

  it("inventedNumbers: las cifras del texto que no están en el mensaje", () => {
    expect(inventedNumbers("Comiste 2.100 kcal en 5 días.", "Días: 5 de 7. Promedio 1.950.")).toEqual([2100]);
    expect(inventedNumbers("Comiste 1950 kcal en 5 de 7 días.", "Días: 5 de 7. Promedio 1.950.")).toEqual([]);
  });

  it("summaryTextProblem: una cifra en palabras se rechaza (inventedNumbers no la ve); con dígitos, pasa", () => {
    const message = "Días por encima de la meta de calorías: 2.";
    expect(summaryTextProblem("Superaste la meta tres días", message)).toBe("escribí las cifras con dígitos");
    expect(summaryTextProblem("Superaste la meta 2 días", message)).toBeNull();
    expect(summaryTextProblem("Comiste la MITAD de lo habitual", message)).toBe("escribí las cifras con dígitos");
    expect(summaryTextProblem("Registraste todos los días", message)).toBeNull(); // "dos" dentro de otra palabra no cuenta
    expect(summaryTextProblem("Superaste la meta 3 días", message)).toBe("estas cifras no están en los números: 3");
  });
});

describe("createWeeklySummaryJob", () => {
  it("un job por la semana, con su lunes en date y la comida fija", () => {
    expect(createWeeklySummaryJob(testDb(), WEEK, NOW)).toMatchObject({
      kind: "weekly_summary", date: WEEK, meal: WEEKLY_SUMMARY_MEAL, inputText: "", status: "pending",
    });
    expect(() => createWeeklySummaryJob(testDb(), "2026-11-03", NOW)).toThrow("La semana empieza en lunes");
  });
});

describe("processWeeklySummaryJob", () => {
  it("con días registrados, Claude redacta y el resumen se guarda con el job done", async () => {
    const db = testDb();
    withEntries(db);
    const job = claimed(db);
    const outcome = await processWeeklySummaryJob(db, job, new FakeProvider(), NOW);
    expect(outcome).toMatchObject({
      withText: true, textProblem: null, calledClaude: true, stats: { weekStart: WEEK, daysLogged: 2, kcal: { avg: 900, goal: null } },
    });
    expect(latestWeeklySummary(db)).toMatchObject({ weekStart: WEEK, text: expect.stringContaining("2 de 7 días") });
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "done", resultJson: JSON.stringify({ weekStart: WEEK, daysLogged: 2, withText: true }) });
  });

  it("sin días registrados no llama a Claude y guarda el resumen sin texto", async () => {
    const db = testDb();
    expect(await processWeeklySummaryJob(db, claimed(db), neverCalled, NOW)).toMatchObject({
      withText: false, calledClaude: false, stats: { daysLogged: 0 },
    });
    expect(latestWeeklySummary(db)).toMatchObject({ weekStart: WEEK, text: null });
  });

  it("una cifra inventada se reintenta con el error; si vuelve, el resumen se guarda sin texto", async () => {
    const db = testDb();
    withEntries(db);
    const invented = { texto: "Comiste 9.999 kcal por día. Bien. Seguí así." };
    const provider = scripted(invented, invented);
    const outcome = await processWeeklySummaryJob(db, claimed(db), provider, NOW);
    expect(provider.requests.map((r) => r.system)).toEqual([SUMMARY_SYSTEM, SUMMARY_SYSTEM]);
    expect(provider.requests[1].user).toContain("estas cifras no están en los números: 9999");
    // Claude respondió, aunque no validara: la instalación anda.
    expect(outcome).toMatchObject({ withText: false, textProblem: "La respuesta del modelo no validó dos veces", calledClaude: true });
    expect(latestWeeklySummary(db)).toMatchObject({ text: null, stats: { daysLogged: 2 } });
  });

  it("una cifra en palabras se reintenta pidiendo dígitos", async () => {
    const db = testDb();
    withEntries(db);
    const provider = scripted({ texto: "Registraste dos días de siete." }, { texto: "Registraste 2 de 7 días. Promedio de 900 kcal." });
    await processWeeklySummaryJob(db, claimed(db), provider, NOW);
    expect(provider.requests[1].user).toContain("escribí las cifras con dígitos");
    expect(latestWeeklySummary(db)?.text).toBe("Registraste 2 de 7 días. Promedio de 900 kcal.");
  });

  it("si corrige en el reintento, queda el texto corregido", async () => {
    const db = testDb();
    withEntries(db);
    const provider = scripted({ texto: "Comiste 9.999 kcal." }, { texto: "Registraste 2 de 7 días. Promedio de 900 kcal. Sumá más días." });
    await processWeeklySummaryJob(db, claimed(db), provider, NOW);
    expect(latestWeeklySummary(db)?.text).toBe("Registraste 2 de 7 días. Promedio de 900 kcal. Sumá más días.");
  });

  it("un error transitorio sale tal cual (el worker decide el reintento) y no guarda nada", async () => {
    const db = testDb();
    withEntries(db);
    const provider: LlmProvider = {
      name: "x",
      complete: async () => {
        throw new TransientLlmError("límite de uso");
      },
    };
    await expect(processWeeklySummaryJob(db, claimed(db), provider, NOW)).rejects.toThrow("límite de uso");
    expect(latestWeeklySummary(db)).toBeNull();
    expect(db.select().from(llmJobs).get()?.status).toBe("running");
  });
});

describe("failedWeeklySummaryJob", () => {
  it("el último resumen que falló del todo y no se guardó", () => {
    const db = testDb();
    expect(failedWeeklySummaryJob(db)).toBeNull();
    const done = claimed(db);
    completeJob(db, done, {}, NOW);
    expect(failedWeeklySummaryJob(db)).toBeNull();
    const failed = createWeeklySummaryJob(db, "2026-11-09", NOW);
    failJob(db, failed.id, "Claude: límite de uso", NOW);
    expect(failedWeeklySummaryJob(db)).toEqual({ id: failed.id, weekStart: "2026-11-09" });
  });
});
