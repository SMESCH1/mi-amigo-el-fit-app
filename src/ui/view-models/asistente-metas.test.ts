import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { deleteWeight } from "@/body/service";
import { llmJobs } from "@/db/schema";
import { createGoalsChatTurn, saveGoalsChatProposal } from "@/llm/goals-chat";
import { claimNextJob, failJob } from "@/llm/jobs";
import { testDb } from "@/test/db";
import { GOALS_CHAT_PROPOSAL_RESULT, makeBodyProfile, makeGoalsChatTurn, makeTdeeHistory } from "@/test/factories";
import { getGoalsChatView } from "@/ui/view-models/asistente-metas";

const TODAY = "2026-11-13";
const NOW = new Date("2026-11-13T15:00:00.000Z");
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const QUESTION = { message: "Bien.", question: { text: "¿A qué ritmo?", options: ["Tranqui", "Rápido"] }, proposal: null, consult: false };

function setup() {
  const db = testDb();
  makeBodyProfile(db, { today: TODAY });
  return db;
}
const ok = (view: ReturnType<typeof getGoalsChatView>) => {
  if (view.status !== "ok") throw new Error(`sin datos: ${view.reason}`);
  return view;
};

describe("getGoalsChatView", () => {
  it("sin perfil o sin peso, o con menos de 18 años, no hay charla", () => {
    expect(getGoalsChatView(testDb(), TODAY, NOW)).toEqual({ status: "sin_datos", reason: "perfil", hasChat: false });
    const young = testDb();
    makeBodyProfile(young, { today: TODAY, birthDate: "2010-01-01" });
    expect(getGoalsChatView(young, TODAY, NOW)).toEqual({ status: "sin_datos", reason: "menor", hasChat: false });
  });

  it("sin datos, pero con una charla guardada, la hoja ofrece borrarla (H7)", () => {
    const db = setup();
    makeGoalsChatTurn(db, { date: TODAY });
    deleteWeight(db, TODAY);
    expect(getGoalsChatView(db, TODAY, NOW)).toEqual({ status: "sin_datos", reason: "perfil", hasChat: true });
    makeBodyProfile(db, { today: TODAY, birthDate: "2010-01-01" });
    expect(getGoalsChatView(db, TODAY, NOW)).toEqual({ status: "sin_datos", reason: "menor", hasChat: true });
  });

  it("después de una respuesta que pide consultar, la propuesta anterior ya no se puede guardar (H6)", () => {
    const db = setup();
    makeGoalsChatTurn(db, { date: TODAY });
    makeGoalsChatTurn(db, { date: TODAY, result: { ...QUESTION, question: null, consult: true } });
    const [first, second] = ok(getGoalsChatView(db, TODAY, NOW)).turns;
    expect(first.status === "done" && first.reply.proposal?.latest).toBe(false);
    expect(second).toMatchObject({ status: "done", reply: { consult: true, proposal: null } });
  });

  it("sin mensajes: los números del código, la primera pregunta y sus opciones", () => {
    expect(getGoalsChatView(setup(), TODAY, NOW)).toEqual({
      status: "ok",
      numbers: {
        ageYears: 30, heightCm: 180, weightKg: 80, bmi: 24.7, bmiCategory: "normal", bmr: 1780, tdee: 2759, formulaTdee: 2759, measured: null,
        lowBmi: false,
      },
      firstQuestion: { text: "¿Qué buscás con tus metas?", options: ["Bajar de peso", "Mantener mi peso", "Ganar músculo", "Todavía no sé"] },
      turns: [],
      startedOn: null,
      canWrite: true,
      turnsLeft: 12,
      quickOptions: ["Bajar de peso", "Mantener mi peso", "Ganar músculo", "Todavía no sé"],
      refreshing: false,
    });
  });

  it("mientras Claude responde: no se escribe y la pantalla se refresca; después de 10 minutos, espera", () => {
    const db = setup();
    const job = createGoalsChatTurn(db, { text: "Bajar de peso", now: NOW });
    const view = ok(getGoalsChatView(db, TODAY, NOW));
    expect(view).toMatchObject({ canWrite: false, quickOptions: [], refreshing: true, startedOn: TODAY, turnsLeft: 11 });
    expect(view.turns).toEqual([{ id: job.id, text: "Bajar de peso", status: "pending", waiting: false }]);
    claimNextJob(db, NOW);
    expect(ok(getGoalsChatView(db, TODAY, at(1))).refreshing).toBe(true);
    db.update(llmJobs).set({ status: "pending", attempts: 1, nextAttemptAt: at(5).toISOString() }).where(eq(llmJobs.id, job.id)).run();
    expect(ok(getGoalsChatView(db, TODAY, at(1)))).toMatchObject({ refreshing: false, turns: [{ status: "pending", waiting: true }] });
  });

  it("con la respuesta: las opciones de su pregunta; un fallado se puede reintentar y no deja escribir", () => {
    const db = setup();
    makeGoalsChatTurn(db, { date: TODAY, result: QUESTION });
    expect(ok(getGoalsChatView(db, TODAY, NOW))).toMatchObject({ canWrite: true, quickOptions: ["Tranqui", "Rápido"] });
    const failed = createGoalsChatTurn(db, { text: "Tranqui", now: NOW });
    failJob(db, failed.id, "no validó");
    const view = ok(getGoalsChatView(db, TODAY, NOW));
    expect(view).toMatchObject({ canWrite: false, quickOptions: [] });
    expect(view.turns.at(-1)).toEqual({ id: failed.id, text: "Tranqui", status: "failed", retryable: true });
  });

  it("solo la última propuesta se puede guardar; guardada, se marca", () => {
    const db = setup();
    const old = makeGoalsChatTurn(db, { date: TODAY });
    const last = makeGoalsChatTurn(db, { date: TODAY });
    const proposals = () => ok(getGoalsChatView(db, TODAY, NOW)).turns.map((t) => (t.status === "done" ? t.reply.proposal : null));
    expect(proposals()).toEqual([
      { jobId: old.id, ...GOALS_CHAT_PROPOSAL_RESULT.proposal, latest: false, saved: false },
      { jobId: last.id, ...GOALS_CHAT_PROPOSAL_RESULT.proposal, latest: true, saved: false },
    ]);
    saveGoalsChatProposal(db, { jobId: last.id, today: TODAY });
    expect(proposals().map((p) => p?.saved)).toEqual([true, true]);
  });

  it("una respuesta guardada que no se puede leer se ve como fallada, sin reintento; al tope, no se escribe", () => {
    const db = setup();
    const broken = makeGoalsChatTurn(db, { date: TODAY });
    db.update(llmJobs).set({ resultJson: "{" }).where(eq(llmJobs.id, broken.id)).run();
    expect(ok(getGoalsChatView(db, TODAY, NOW)).turns).toEqual([{ id: broken.id, text: "Bajar de peso", status: "failed", retryable: false }]);
    for (let i = 0; i < 11; i++) makeGoalsChatTurn(db, { date: TODAY, result: QUESTION });
    expect(ok(getGoalsChatView(db, TODAY, NOW))).toMatchObject({ canWrite: false, turnsLeft: 0, quickOptions: [] });
  });

  it("con IMC menor a 18,5, lo marca", () => {
    const db = testDb();
    makeBodyProfile(db, { today: TODAY, weightKg: 55 });
    expect(ok(getGoalsChatView(db, TODAY, NOW)).numbers).toMatchObject({ bmi: 17, bmiCategory: "bajo_peso", lowBmi: true });
  });

  it("con 6 semanas de registro, el gasto es el medido, con la fórmula al lado (plan 11)", () => {
    const db = setup();
    makeTdeeHistory(db, { today: TODAY, kcal: 2400 });
    expect(ok(getGoalsChatView(db, TODAY, NOW)).numbers).toMatchObject({
      bmr: 1780, tdee: 2400, formulaTdee: 2759, measured: { windowDays: 28, confidence: "alta" },
    });
  });
});
