import { beforeEach, describe, expect, it, vi } from "vitest";
import { logWeight } from "@/body/service";
import { goals, llmJobs } from "@/db/schema";
import { todayAR } from "@/lib/dates";
import { createGoalsChatTurn, listGoalsChat } from "@/llm/goals-chat";
import { claimNextJob, failJob } from "@/llm/jobs";
import { getGoalsForDate, getProfile } from "@/profile/service";
import {
  discardGoalsChatTurnAction, resetGoalsChatAction, saveGoalsChatProposalAction, sendGoalsChatAction,
} from "@/server/actions/goals-chat";
import { GOALS_CHAT_PROPOSAL_RESULT, makeBodyProfile, makeGoalsChatTurn } from "@/test/factories";
import { form, refreshMock, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/cache", async () => (await import("@/test/next-mocks")).nextMocks.cache);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

const IDLE = { ok: true } as const;

/** Base nueva con perfil y 80 kg hoy (makeBodyProfile). */
function setup() {
  const db = resetNextMocks();
  makeBodyProfile(db);
  return db;
}

beforeEach(() => {
  resetNextMocks();
});

describe("sendGoalsChatAction", () => {
  it("crea el turno con el texto y refresca; el estado y los intentos no salen del formulario", async () => {
    const db = setup();
    expect(await sendGoalsChatAction(IDLE, form({ texto: " Bajar de peso ", status: "done", attempts: "9" }))).toEqual({ ok: true });
    expect(db.select().from(llmJobs).get()).toMatchObject({ kind: "goals_chat", inputText: "Bajar de peso", status: "pending", attempts: 0 });
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("valida el texto y muestra los motivos del dominio", async () => {
    setup();
    expect(await sendGoalsChatAction(IDLE, form({ texto: " " }))).toMatchObject({ ok: false, error: "Escribí tu respuesta" });
    expect(await sendGoalsChatAction(IDLE, form({ texto: "hola" }))).toEqual({ ok: true });
    expect(await sendGoalsChatAction(IDLE, form({ texto: "otra" }))).toEqual({ ok: false, error: "Esperá la respuesta de Claude" });
    resetNextMocks();
    expect(await sendGoalsChatAction(IDLE, form({ texto: "hola" }))).toEqual({
      ok: false,
      error: "Completá tu perfil y tu peso en Metas para armar tus metas con Claude",
    });
  });
});

describe("borrar un mensaje y empezar de nuevo", () => {
  it("borra el último mensaje fallado; uno respondido no", async () => {
    const db = setup();
    const done = makeGoalsChatTurn(db);
    const failed = createGoalsChatTurn(db, { text: "otro" });
    failJob(db, failed.id, "no validó");
    expect(await discardGoalsChatTurnAction(IDLE, form({ id: String(done.id) }))).toEqual({ ok: false, error: "Ese mensaje ya no está para borrar" });
    expect(await discardGoalsChatTurnAction(IDLE, form({ id: String(failed.id) }))).toEqual({ ok: true });
    expect(listGoalsChat(db).map((t) => t.id)).toEqual([done.id]);
  });

  it("empezar de nuevo borra la charla; mientras Claude responde, avisa y no borra", async () => {
    const db = setup();
    makeGoalsChatTurn(db);
    createGoalsChatTurn(db, { text: "otro" });
    claimNextJob(db);
    expect(await resetGoalsChatAction()).toEqual({ ok: false, error: "Claude está respondiendo: esperá a que termine" });
    expect(listGoalsChat(db)).toHaveLength(2);
    db.update(llmJobs).set({ status: "done" }).run();
    expect(await resetGoalsChatAction()).toEqual({ ok: true });
    expect(listGoalsChat(db)).toEqual([]);
  });
});

describe("saveGoalsChatProposalAction", () => {
  it("guarda la propuesta del job desde hoy, con el objetivo en el perfil; los valores del formulario no cuentan", async () => {
    const db = setup();
    const job = makeGoalsChatTurn(db);
    const result = await saveGoalsChatProposalAction(IDLE, form({ id: String(job.id), kcal: "900", objective: "subir" }));
    expect(result).toEqual({ ok: true });
    expect(getGoalsForDate(db, todayAR())).toMatchObject({ effectiveFrom: todayAR(), kcal: 2400, proteinG: 150, carbsG: 293, fatG: 70, waterMl: 2800 });
    expect(getProfile(db)?.objective).toBe("bajar_suave");
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it("un job adulterado con carbsG: 999 guarda los carbohidratos que calcula el código", async () => {
    const db = setup();
    const proposal = { ...GOALS_CHAT_PROPOSAL_RESULT.proposal!, carbsG: 999 };
    const job = makeGoalsChatTurn(db, { result: { ...GOALS_CHAT_PROPOSAL_RESULT, proposal } });
    expect(await saveGoalsChatProposalAction(IDLE, form({ id: String(job.id), carbsG: "999" }))).toEqual({ ok: true });
    expect(getGoalsForDate(db, todayAR())).toMatchObject({ kcal: 2400, proteinG: 150, carbsG: 293, fatG: 70, waterMl: 2800 });
  });

  it("un doble toque guarda una sola vez: los dos salen bien y queda una fila de metas", async () => {
    const db = setup();
    const job = makeGoalsChatTurn(db);
    const save = () => saveGoalsChatProposalAction(IDLE, form({ id: String(job.id) }));
    expect(await Promise.all([save(), save()])).toEqual([{ ok: true }, { ok: true }]);
    expect(db.select().from(goals).all()).toHaveLength(1);
    expect(getGoalsForDate(db, todayAR())).toMatchObject({ kcal: 2400, carbsG: 293 });
  });

  it("después de una respuesta que pide consultar, la propuesta anterior no se guarda", async () => {
    const db = setup();
    const job = makeGoalsChatTurn(db);
    makeGoalsChatTurn(db, { result: { message: "Consultá con un profesional.", question: null, proposal: null, consult: true } });
    expect(await saveGoalsChatProposalAction(IDLE, form({ id: String(job.id) }))).toEqual({
      ok: false,
      error: "Esa propuesta ya no está: guardá la última de la charla",
    });
    expect(db.select().from(goals).all()).toEqual([]);
  });

  it("una propuesta que no es la última, o que con los datos de hoy no entra, no se guarda", async () => {
    const db = setup();
    const old = makeGoalsChatTurn(db);
    const last = makeGoalsChatTurn(db);
    expect(await saveGoalsChatProposalAction(IDLE, form({ id: String(old.id) }))).toEqual({
      ok: false,
      error: "Esa propuesta ya no está: guardá la última de la charla",
    });
    logWeight(db, todayAR(), 120);
    expect(await saveGoalsChatProposalAction(IDLE, form({ id: String(last.id) }))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^Con tus datos de hoy, la propuesta no entra: las kcal \(2400\)/),
    });
    expect(db.select().from(goals).all()).toEqual([]);
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
