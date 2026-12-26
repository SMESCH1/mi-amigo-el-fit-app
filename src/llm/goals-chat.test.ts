import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { deleteWeight, logWeight } from "@/body/service";
import { goals, llmJobs } from "@/db/schema";
import {
  createGoalsChatTurn, deleteStaleGoalsChat, discardGoalsChatTurn, latestGoalsChatProposal, listGoalsChat, processGoalsChatJob, resetGoalsChat,
  saveGoalsChatProposal,
} from "@/llm/goals-chat";
import { GOALS_CHAT_SYSTEM, MISSING_DATA_RESULT, parseGoalsChatResult, UNDERAGE_RESULT, type GoalsChatReply } from "@/llm/goals-chat-reply";
import { claimNextJob, createParseJob, failJob, type LlmJob } from "@/llm/jobs";
import { InvalidLlmResponseError, type LlmProvider, type LlmRequest } from "@/llm/provider";
import { getBodyNumbers, getGoalsForDate, getProfile } from "@/profile/service";
import { testDb } from "@/test/db";
import { GOALS_CHAT_PROPOSAL_RESULT, makeBodyProfile, makeGoalsChatTurn } from "@/test/factories";

const TODAY = "2026-11-13";
/** Viernes 13, 12:00 en Argentina. */
const NOW = new Date("2026-11-13T15:00:00.000Z");
const QUESTION: GoalsChatReply = {
  mensaje: "Bien. Vamos de a poco.",
  pregunta: { texto: "¿A qué ritmo querés ir?", opciones: ["Tranqui", "Más rápido"] },
  propuesta: null,
  consultar: false,
};
const PROPOSAL: GoalsChatReply = {
  mensaje: "Te propongo esto.",
  pregunta: null,
  propuesta: { objetivo: "bajar_suave", kcal: 2400, proteina_g: 150, grasa_g: 70, agua_ml: 2800 },
  consultar: false,
};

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

/** Perfil y 80 kg hoy (makeBodyProfile): basal 1780 y gasto 2759. */
function setup(o: Parameters<typeof makeBodyProfile>[1] = {}) {
  const db = testDb();
  makeBodyProfile(db, { today: TODAY, ...o });
  return db;
}

/** Crea un turno y lo toma, como el worker. */
function turn(db: ReturnType<typeof testDb>, text = "Bajar de peso"): LlmJob {
  createGoalsChatTurn(db, { text, now: NOW });
  const job = claimNextJob(db, NOW);
  if (!job) throw new Error("no se tomó el job");
  return job;
}

const resultOf = (db: ReturnType<typeof testDb>, id: number) =>
  parseGoalsChatResult(db.select().from(llmJobs).where(eq(llmJobs.id, id)).get()?.resultJson ?? null);

describe("createGoalsChatTurn", () => {
  it("crea el turno con el texto en una línea, el día de hoy y la comida fija", () => {
    const db = setup();
    const job = createGoalsChatTurn(db, { text: "  Bajar\n de   peso ", now: NOW });
    expect(job).toMatchObject({ kind: "goals_chat", inputText: "Bajar de peso", date: TODAY, meal: "colacion", status: "pending", attempts: 0 });
  });

  it("sin perfil o sin peso, o con menos de 18 años, no se puede", () => {
    expect(() => createGoalsChatTurn(testDb(), { text: "hola", now: NOW })).toThrow("Completá tu perfil y tu peso en Metas");
    const young = setup({ birthDate: "2010-01-01" });
    expect(() => createGoalsChatTurn(young, { text: "hola", now: NOW })).toThrow("El asistente de metas es para mayores de 18 años");
  });

  it("texto vacío o de más de 300 letras", () => {
    const db = setup();
    expect(() => createGoalsChatTurn(db, { text: "   ", now: NOW })).toThrow("Escribí tu respuesta");
    expect(() => createGoalsChatTurn(db, { text: "a".repeat(301), now: NOW })).toThrow("Hasta 300 letras");
  });

  it("de a un mensaje: con el anterior esperando o fallado, no se escribe otro", () => {
    const db = setup();
    const first = createGoalsChatTurn(db, { text: "Bajar de peso", now: NOW });
    expect(() => createGoalsChatTurn(db, { text: "otro", now: NOW })).toThrow("Esperá la respuesta de Claude");
    failJob(db, first.id, "no validó");
    expect(() => createGoalsChatTurn(db, { text: "otro", now: NOW })).toThrow("Probá de nuevo o borrá tu último mensaje");
  });

  it("hasta 12 mensajes por charla", () => {
    const db = setup();
    for (let i = 0; i < 12; i++) makeGoalsChatTurn(db, { date: TODAY });
    expect(() => createGoalsChatTurn(db, { text: "uno más", now: NOW })).toThrow(
      "La charla llegó a 12 mensajes: guardá la propuesta o empezá de nuevo",
    );
  });
});

describe("processGoalsChatJob", () => {
  it("una pregunta: manda los números del código y la charla, y guarda la respuesta", async () => {
    const db = setup();
    const job = turn(db);
    const provider = scripted(QUESTION);
    expect(await processGoalsChatJob(db, job, provider, NOW)).toEqual({ calledClaude: true, proposal: false });
    expect(provider.requests[0].system).toBe(GOALS_CHAT_SYSTEM);
    expect(provider.requests[0].user).toContain("Gasto diario estimado: 2759 kcal.");
    expect(provider.requests[0].user).toMatch(/Usuario: Bajar de peso\n<\/charla>$/);
    expect(db.select().from(llmJobs).get()?.status).toBe("done");
    expect(resultOf(db, job.id)).toEqual({
      message: "Bien. Vamos de a poco.",
      question: { text: "¿A qué ritmo querés ir?", options: ["Tranqui", "Más rápido"] },
      proposal: null,
      consult: false,
    });
  });

  it("el turno siguiente lleva la charla anterior; la propuesta queda con los carbohidratos del código", async () => {
    const db = setup();
    await processGoalsChatJob(db, turn(db), scripted(QUESTION), NOW);
    const second = turn(db, "Tranqui");
    const provider = scripted(PROPOSAL);
    expect(await processGoalsChatJob(db, second, provider, NOW)).toEqual({ calledClaude: true, proposal: true });
    expect(provider.requests[0].user).toContain(
      "Usuario: Bajar de peso\nAsistente: Bien. Vamos de a poco. ¿A qué ritmo querés ir? (opciones: Tranqui / Más rápido)\nUsuario: Tranqui\n</charla>",
    );
    expect(resultOf(db, second.id)?.proposal).toEqual(GOALS_CHAT_PROPOSAL_RESULT.proposal);
  });

  it("una propuesta fuera de rango vuelve a Claude con el problema; si la corrige, queda", async () => {
    const db = setup();
    const job = turn(db);
    const low = { ...PROPOSAL, propuesta: { ...PROPOSAL.propuesta!, kcal: 2000 } };
    const provider = scripted(low, PROPOSAL);
    await processGoalsChatJob(db, job, provider, NOW);
    expect(provider.requests[1].user).toContain(
      "Tu respuesta anterior no validó: propuesta: las kcal (2000) tienen que estar entre 2069 y 3173.",
    );
    expect(resultOf(db, job.id)?.proposal?.kcal).toBe(2400);
  });

  it("dos veces fuera de rango: InvalidLlmResponseError, y el job queda para que lo falle el worker", async () => {
    const db = setup();
    const job = turn(db);
    const low = { ...PROPOSAL, propuesta: { ...PROPOSAL.propuesta!, kcal: 2000 } };
    await expect(processGoalsChatJob(db, job, scripted(low, low), NOW)).rejects.toThrow(InvalidLlmResponseError);
    expect(db.select().from(llmJobs).get()).toMatchObject({ status: "running", resultJson: null });
  });

  it("con IMC menor a 18,5 no pasa una propuesta para bajar", async () => {
    // 55 kg y 180 cm: IMC 17. Gasto 2372: sin déficit, las kcal van de 2372 a 2728.
    const db = setup({ weightKg: 55 });
    const job = turn(db);
    const loss = { ...PROPOSAL, propuesta: { objetivo: "bajar" as const, kcal: 2000, proteina_g: 99, grasa_g: 60, agua_ml: 1925 } };
    const keep = { ...PROPOSAL, propuesta: { objetivo: "mantener" as const, kcal: 2400, proteina_g: 99, grasa_g: 70, agua_ml: 1925 } };
    const provider = scripted(loss, keep);
    await processGoalsChatJob(db, job, provider, NOW);
    expect(provider.requests[0].user).toContain("IMC menor a 18,5");
    expect(provider.requests[1].user).toContain("propuesta: con un IMC menor a 18,5 no se proponen metas para bajar de peso");
    expect(resultOf(db, job.id)?.proposal).toMatchObject({ objective: "mantener", kcal: 2400, carbsG: 344 });
  });

  it("si al procesarlo ya no está el peso, no llama a Claude y lo dice", async () => {
    const db = setup();
    const job = turn(db);
    deleteWeight(db, TODAY);
    expect(await processGoalsChatJob(db, job, neverCalled, NOW)).toEqual({ calledClaude: false, proposal: false, skipped: "sin perfil o sin peso" });
    expect(resultOf(db, job.id)).toEqual(MISSING_DATA_RESULT);
  });

  it("si al procesarlo tiene menos de 18 años (cambió el perfil mientras esperaba), no llama a Claude (H8)", async () => {
    const db = setup();
    const job = turn(db);
    makeBodyProfile(db, { today: TODAY, birthDate: "2010-01-01" });
    expect(await processGoalsChatJob(db, job, neverCalled, NOW)).toEqual({ calledClaude: false, proposal: false, skipped: "menor de 18 años" });
    expect(resultOf(db, job.id)).toEqual(UNDERAGE_RESULT);
  });

  it("una respuesta que pide consultar y trae propuesta vuelve a Claude; queda la que viene sin propuesta (H6)", async () => {
    const db = setup();
    const job = turn(db, "Tengo bulimia");
    const both = { ...PROPOSAL, mensaje: "Consultá con un profesional.", consultar: true };
    const consult = { ...both, propuesta: null };
    const provider = scripted(both, consult);
    expect(await processGoalsChatJob(db, job, provider, NOW)).toEqual({ calledClaude: true, proposal: false });
    expect(provider.requests[1].user).toContain("Tu respuesta anterior no validó: con consultar: true no va propuesta.");
    expect(resultOf(db, job.id)).toMatchObject({ consult: true, proposal: null });
  });
});

describe("borrar un mensaje y empezar de nuevo", () => {
  it("se borra el último mensaje fallado o esperando, nunca uno respondido ni de otro tipo", () => {
    const db = setup();
    const done = makeGoalsChatTurn(db, { date: TODAY });
    const failed = createGoalsChatTurn(db, { text: "otro", now: NOW });
    failJob(db, failed.id, "no validó");
    const text = createParseJob(db, { text: "pan", date: TODAY, meal: "cena" });
    failJob(db, text.id, "no validó");
    expect(discardGoalsChatTurn(db, done.id, NOW)).toBe(false);
    expect(discardGoalsChatTurn(db, text.id, NOW)).toBe(false);
    expect(discardGoalsChatTurn(db, failed.id, NOW)).toBe(true);
    expect(listGoalsChat(db).map((t) => t.id)).toEqual([done.id]);
  });

  it("empezar de nuevo borra la charla entera, pero no mientras Claude responde", () => {
    const db = setup();
    makeGoalsChatTurn(db, { date: TODAY });
    turn(db, "otro"); // running desde NOW
    const text = createParseJob(db, { text: "pan", date: TODAY, meal: "cena" });
    expect(resetGoalsChat(db, NOW)).toBe("running");
    expect(listGoalsChat(db)).toHaveLength(2);
    // Un running sin novedades hace 20 minutos quedó huérfano: se borra.
    expect(resetGoalsChat(db, new Date(NOW.getTime() + 20 * 60_000))).toBe("reset");
    expect(listGoalsChat(db)).toEqual([]);
    expect(db.select().from(llmJobs).all().map((j) => j.id)).toEqual([text.id]);
  });
});

describe("vencimiento (H7)", () => {
  it("la limpieza diaria borra entera la charla que empezó hace más de 30 días, y nada más", () => {
    const db = setup();
    makeGoalsChatTurn(db, { date: "2026-10-13" });
    makeGoalsChatTurn(db, { date: "2026-11-10" });
    const text = createParseJob(db, { text: "pan", date: "2026-10-01", meal: "cena" });
    // El 2026-11-12 la charla tiene 30 días: queda.
    expect(deleteStaleGoalsChat(db, "2026-11-12", NOW)).toBe(0);
    expect(listGoalsChat(db)).toHaveLength(2);
    // El 2026-11-13 tiene 31: se va entera, también el mensaje de hace 3 días.
    expect(deleteStaleGoalsChat(db, TODAY, NOW)).toBe(2);
    expect(listGoalsChat(db)).toEqual([]);
    expect(db.select().from(llmJobs).all().map((j) => j.id)).toEqual([text.id]);
    expect(deleteStaleGoalsChat(db, TODAY, NOW)).toBe(0);
  });

  it("si Claude está respondiendo un turno, la charla queda para la limpieza del día siguiente", () => {
    const db = setup();
    makeGoalsChatTurn(db, { date: "2026-10-01" });
    turn(db, "otro"); // running desde NOW
    expect(deleteStaleGoalsChat(db, TODAY, NOW)).toBe(0);
    expect(listGoalsChat(db)).toHaveLength(2);
  });
});

describe("guardar la propuesta", () => {
  const QUESTION_RESULT = { message: "¿Seguimos?", question: null, proposal: null, consult: false };

  it("la última propuesta de la charla es la única que se puede guardar", () => {
    const db = setup();
    makeGoalsChatTurn(db, { date: TODAY });
    makeGoalsChatTurn(db, { date: TODAY, result: QUESTION_RESULT });
    const last = makeGoalsChatTurn(db, { date: TODAY });
    makeGoalsChatTurn(db, { date: TODAY, result: QUESTION_RESULT });
    expect(latestGoalsChatProposal(db)?.jobId).toBe(last.id);
    expect(latestGoalsChatProposal(testDb())).toBeNull();
  });

  it("después de una respuesta que pide consultar con un profesional, no queda propuesta para guardar (H6)", () => {
    const db = setup();
    const CONSULT_RESULT = { message: "Consultá con un profesional.", question: null, proposal: null, consult: true };
    const before = makeGoalsChatTurn(db, { date: TODAY });
    makeGoalsChatTurn(db, { date: TODAY, result: CONSULT_RESULT });
    makeGoalsChatTurn(db, { date: TODAY, result: QUESTION_RESULT });
    expect(latestGoalsChatProposal(db)).toBeNull();
    expect(() => saveGoalsChatProposal(db, { jobId: before.id, today: TODAY })).toThrow("Esa propuesta ya no está");
    expect(db.select().from(goals).all()).toEqual([]);
    // Una propuesta nueva, después del "consultá", sí se puede guardar.
    const after = makeGoalsChatTurn(db, { date: TODAY });
    expect(latestGoalsChatProposal(db)?.jobId).toBe(after.id);
    // Un resultado viejo con consult y propuesta a la vez tampoco se guarda.
    const both = makeGoalsChatTurn(db, { date: TODAY, result: { ...GOALS_CHAT_PROPOSAL_RESULT, consult: true } });
    expect(latestGoalsChatProposal(db)).toBeNull();
    expect(() => saveGoalsChatProposal(db, { jobId: both.id, today: TODAY })).toThrow("Esa propuesta ya no está");
  });

  it("con menos de 18 años no se guarda, con el mismo error que al escribir (H8)", () => {
    const db = setup();
    const job = makeGoalsChatTurn(db, { date: TODAY });
    makeBodyProfile(db, { today: TODAY, birthDate: "2010-01-01" });
    expect(() => saveGoalsChatProposal(db, { jobId: job.id, today: TODAY })).toThrow("El asistente de metas es para mayores de 18 años");
    expect(db.select().from(goals).all()).toEqual([]);
  });

  it("guardar dos veces la misma propuesta (doble toque) deja una sola fila de metas", () => {
    const db = setup();
    const job = makeGoalsChatTurn(db, { date: TODAY });
    const first = saveGoalsChatProposal(db, { jobId: job.id, today: TODAY });
    const second = saveGoalsChatProposal(db, { jobId: job.id, today: TODAY });
    expect(second).toEqual(first);
    expect(db.select().from(goals).all()).toHaveLength(1);
  });

  it("queda vigente desde hoy, con los carbohidratos del código, y el objetivo pasa al perfil", () => {
    const db = setup({ objective: "mantener" });
    const job = makeGoalsChatTurn(db, { date: TODAY });
    const saved = saveGoalsChatProposal(db, { jobId: job.id, today: TODAY });
    expect(saved).toMatchObject({ effectiveFrom: TODAY, kcal: 2400, proteinG: 150, carbsG: 293, fatG: 70, waterMl: 2800, source: "manual" });
    expect(getGoalsForDate(db, TODAY)?.id).toBe(saved.id);
    expect(getProfile(db)?.objective).toBe("bajar_suave");
  });

  it("si coincide con la calculadora para ese objetivo, el origen es calculated", () => {
    const db = setup();
    const c = getBodyNumbers(db, TODAY)!.byObjective.bajar;
    const proposal = { objective: "bajar" as const, ...c };
    const job = makeGoalsChatTurn(db, { date: TODAY, result: { ...GOALS_CHAT_PROPOSAL_RESULT, proposal } });
    expect(saveGoalsChatProposal(db, { jobId: job.id, today: TODAY })).toMatchObject({ kcal: 2207, source: "calculated" });
    expect(getProfile(db)?.objective).toBe("bajar");
  });

  it("una propuesta vieja, o una que con los datos de hoy no entra, no se guarda", () => {
    const db = setup();
    const old = makeGoalsChatTurn(db, { date: TODAY });
    const last = makeGoalsChatTurn(db, { date: TODAY });
    expect(() => saveGoalsChatProposal(db, { jobId: old.id, today: TODAY })).toThrow("Esa propuesta ya no está");
    // Con 120 kg, el gasto pasa a 3379: 2400 kcal quedan debajo del déficit máximo.
    logWeight(db, TODAY, 120);
    expect(() => saveGoalsChatProposal(db, { jobId: last.id, today: TODAY })).toThrow(
      "Con tus datos de hoy, la propuesta no entra: las kcal (2400) tienen que estar entre 2534 y 3886. Pedile otra a Claude.",
    );
    expect(db.select().from(goals).all()).toEqual([]);
    expect(getProfile(db)?.objective).toBe("bajar_suave");
  });
});
