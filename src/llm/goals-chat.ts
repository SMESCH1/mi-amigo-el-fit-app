import { and, asc, eq, gte } from "drizzle-orm";
import { inTransaction, type Db } from "@/db/client";
import { llmJobs, type Meal } from "@/db/schema";
import { addDays, todayAR } from "@/lib/dates";
import { GOALS_CHAT_MAX_TEXT, GOALS_CHAT_MAX_TURNS } from "@/lib/goals-chat-limits";
import {
  buildGoalsChatMessage, GOALS_CHAT_SYSTEM, goalsChatJsonSchema, goalsChatReplySchema, MISSING_DATA_RESULT, parseGoalsChatResult,
  toGoalsChatResult, UNDERAGE_RESULT, type GoalsChatMessageInput, type GoalsChatReply, type GoalsChatResult,
} from "@/llm/goals-chat-reply";
import { completeJob, discardJob, ORPHANED_RUNNING_MS, type LlmJob } from "@/llm/jobs";
import { InvalidLlmResponseError, type LlmProvider } from "@/llm/provider";
import { callValidated } from "@/llm/validated";
import { checkProposal, type ProposalGoals } from "@/nutrition/proposal";
import { getBodyNumbers, getGoalsForDate, getProfile, saveGoals, saveProfile, type Goals } from "@/profile/service";

/**
 * llm_jobs.meal es NOT NULL y un turno de la charla no es de ninguna comida: va este valor fijo, que nadie lee
 * (Hoy solo muestra los parse_text). El día va en `date` y el mensaje del usuario, en `input_text`.
 */
export const GOALS_CHAT_MEAL: Meal = "colacion";
/** Las categorías del IMC de la OMS son para adultos (decisión 8). */
export const GOALS_CHAT_MIN_AGE = 18;
export const NO_BODY_DATA = "Completá tu perfil y tu peso en Metas para armar tus metas con Claude";
export const UNDERAGE = "El asistente de metas es para mayores de 18 años";

/** La charla: todos los turnos goals_chat, del primero al último. Hay una sola (decisión 2). */
export function listGoalsChat(db: Db): LlmJob[] {
  return db.select().from(llmJobs).where(eq(llmJobs.kind, "goals_chat")).orderBy(asc(llmJobs.id)).all();
}

/**
 * Un mensaje del usuario: crea el turno, que responde el worker. Solo con perfil y peso, con el turno anterior
 * respondido y hasta 12 mensajes. Todo en una transacción: dos toques no crean dos turnos.
 */
export function createGoalsChatTurn(db: Db, input: { text: string; now?: Date }): LlmJob {
  const text = input.text.replace(/\s+/g, " ").trim();
  if (!text) throw new Error("Escribí tu respuesta");
  if (text.length > GOALS_CHAT_MAX_TEXT) throw new Error(`Hasta ${GOALS_CHAT_MAX_TEXT} letras`);
  const now = input.now ?? new Date();
  const today = todayAR(now);
  return inTransaction(db, () => {
    const numbers = getBodyNumbers(db, today);
    if (!numbers) throw new Error(NO_BODY_DATA);
    if (numbers.ageYears < GOALS_CHAT_MIN_AGE) throw new Error(UNDERAGE);
    const turns = listGoalsChat(db);
    const last = turns.at(-1);
    if (last?.status === "pending" || last?.status === "running") throw new Error("Esperá la respuesta de Claude");
    if (last?.status === "failed") throw new Error("Probá de nuevo o borrá tu último mensaje antes de escribir otro");
    if (turns.length >= GOALS_CHAT_MAX_TURNS) {
      throw new Error(`La charla llegó a ${GOALS_CHAT_MAX_TURNS} mensajes: guardá la propuesta o empezá de nuevo`);
    }
    const at = now.toISOString();
    return db
      .insert(llmJobs)
      .values({ kind: "goals_chat", inputText: text, date: today, meal: GOALS_CHAT_MEAL, createdAt: at, updatedAt: at, nextAttemptAt: at })
      .returning()
      .get();
  });
}

/**
 * Una llamada con su validación (como readLabel en el plan 7): si la respuesta no pasa zod, las opciones o
 * checkProposal, un reintento con el problema; si vuelve a fallar, InvalidLlmResponseError. La usan el worker y el
 * canario.
 */
export async function askGoalsChat(provider: LlmProvider, input: GoalsChatMessageInput): Promise<GoalsChatResult> {
  const check = (reply: GoalsChatReply) => {
    const converted = toGoalsChatResult(reply, input.numbers);
    return "problem" in converted ? converted.problem : null;
  };
  const reply = await callValidated(provider, GOALS_CHAT_SYSTEM, buildGoalsChatMessage(input), goalsChatJsonSchema, goalsChatReplySchema, check);
  const converted = toGoalsChatResult(reply, input.numbers);
  // No pasa: check ya lo miró con los mismos números.
  if ("problem" in converted) throw new InvalidLlmResponseError(converted.problem);
  return converted.result;
}

/**
 * calledClaude: si hubo una llamada que terminó. El worker solo sale de failing con una (Healthchecks). Sin llamada,
 * `skipped` dice por qué, para el log.
 */
export type GoalsChatOutcome =
  | { calledClaude: true; proposal: boolean }
  | { calledClaude: false; proposal: false; skipped: "sin perfil o sin peso" | "menor de 18 años" };

/**
 * Un turno (plan 8): una llamada con los números del código y la charla entera; si la respuesta no valida (zod,
 * opciones o checkProposal), un reintento con el problema. Los números se calculan de nuevo en cada turno, con el
 * perfil y el último peso de ese momento. Sin perfil, sin peso o con menos de 18 años no se llama a Claude: el turno
 * queda con una respuesta fija.
 */
export async function processGoalsChatJob(db: Db, job: LlmJob, provider: LlmProvider, now: Date = new Date()): Promise<GoalsChatOutcome> {
  const today = todayAR(now);
  const numbers = getBodyNumbers(db, today);
  const finish = (result: GoalsChatResult) => inTransaction(db, () => completeJob(db, job, result, now));
  if (!numbers) {
    finish(MISSING_DATA_RESULT);
    return { calledClaude: false, proposal: false, skipped: "sin perfil o sin peso" };
  }
  if (numbers.ageYears < GOALS_CHAT_MIN_AGE) {
    finish(UNDERAGE_RESULT);
    return { calledClaude: false, proposal: false, skipped: "menor de 18 años" };
  }
  const history = listGoalsChat(db)
    .filter((turn) => turn.id < job.id && turn.status === "done")
    .map((turn) => ({ text: turn.inputText, result: parseGoalsChatResult(turn.resultJson) }));
  const result = await askGoalsChat(provider, {
    numbers,
    current: getGoalsForDate(db, today) ?? null,
    history,
    text: job.inputText,
    turn: history.length + 1,
    maxTurns: GOALS_CHAT_MAX_TURNS,
  });
  // Si el job volvió a la cola y lo tomó otro, completeJob tira (lease) y no guarda nada.
  finish(result);
  return { calledClaude: true, proposal: result.proposal !== null };
}

/** "Borrar" el último mensaje si falló o quedó esperando: un turno pendiente o fallado, nunca uno que corre. */
export function discardGoalsChatTurn(db: Db, id: number, now: Date = new Date()): boolean {
  return discardJob(db, id, now, ["goals_chat"]);
}

/** reset: se borró la charla. running: Claude está respondiendo y no se toca. */
export type ResetGoalsChatResult = "reset" | "running";

/** "Empezar de nuevo": borra la charla entera, salvo que el worker esté respondiendo un turno (uno huérfano sí se borra). */
export function resetGoalsChat(db: Db, now: Date = new Date()): ResetGoalsChatResult {
  return inTransaction(db, () => {
    const busy = db
      .select({ id: llmJobs.id })
      .from(llmJobs)
      .where(
        and(
          eq(llmJobs.kind, "goals_chat"),
          eq(llmJobs.status, "running"),
          gte(llmJobs.updatedAt, new Date(now.getTime() - ORPHANED_RUNNING_MS).toISOString()),
        ),
      )
      .get();
    if (busy) return "running";
    db.delete(llmJobs).where(eq(llmJobs.kind, "goals_chat")).run();
    return "reset";
  });
}

/** Días que queda guardada una charla, contados desde su primer mensaje (revisión del plan 8, H7). */
export const GOALS_CHAT_RETENTION_DAYS = 30;

/**
 * Limpieza diaria del worker: la charla que empezó hace más de 30 días se borra entera, como con "Empezar de nuevo".
 * Entera y no por mensaje: una charla sin su principio confundiría a Claude. Lo que escribió el usuario puede traer algo
 * médico, y así no queda en la base ni en los backups sin fecha de vencimiento. Si Claude está respondiendo un turno,
 * queda para la limpieza del día siguiente. Devuelve cuántos mensajes borró.
 */
export function deleteStaleGoalsChat(db: Db, today: string, now: Date = new Date()): number {
  const oldestKept = addDays(today, -GOALS_CHAT_RETENTION_DAYS);
  return inTransaction(db, () => {
    const turns = listGoalsChat(db);
    if (turns.length === 0 || turns[0].date >= oldestKept) return 0;
    return resetGoalsChat(db, now) === "reset" ? turns.length : 0;
  });
}

/**
 * La última propuesta de la charla: la única que se puede guardar (decisión 10). Si después de ella hay una respuesta
 * que pide consultar con un profesional (`consult`), ninguna: la charla ya no tiene propuesta para guardar. Lo
 * garantiza el código, no el prompt.
 */
export function latestGoalsChatProposal(db: Db): { jobId: number; proposal: ProposalGoals } | null {
  const turns = listGoalsChat(db);
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (turn.status !== "done") continue;
    const result = parseGoalsChatResult(turn.resultJson);
    if (result?.consult) return null;
    if (result?.proposal) return { jobId: turn.id, proposal: result.proposal };
  }
  return null;
}

/**
 * "Guardar estas metas" (decisión 10): la última propuesta, controlada otra vez con los números de hoy, queda vigente
 * desde hoy como al guardarla a mano. Si el objetivo cambió, también se actualiza en el perfil. Todo en una
 * transacción. Qué se guarda sale del job, nunca del formulario.
 */
export function saveGoalsChatProposal(db: Db, input: { jobId: number; today: string }): Goals {
  return inTransaction(db, () => {
    const latest = latestGoalsChatProposal(db);
    if (!latest || latest.jobId !== input.jobId) throw new Error("Esa propuesta ya no está: guardá la última de la charla");
    const numbers = getBodyNumbers(db, input.today);
    const profile = getProfile(db);
    if (!numbers || !profile) throw new Error(NO_BODY_DATA);
    if (numbers.ageYears < GOALS_CHAT_MIN_AGE) throw new Error(UNDERAGE);
    const { objective, kcal, proteinG, fatG, waterMl } = latest.proposal;
    const checked = checkProposal({ objective, kcal, proteinG, fatG, waterMl }, numbers);
    if ("problem" in checked) throw new Error(`Con tus datos de hoy, la propuesta no entra: ${checked.problem}. Pedile otra a Claude.`);
    const goals = checked.goals;
    if (profile.objective !== goals.objective) {
      const { sex, birthDate, heightCm, activityLevel } = profile;
      saveProfile(db, { sex, birthDate, heightCm, activityLevel, objective: goals.objective }, input.today);
    }
    const calculator = numbers.byObjective[goals.objective];
    const keys = ["kcal", "proteinG", "carbsG", "fatG", "waterMl"] as const;
    const source = keys.every((key) => calculator[key] === goals[key]) ? "calculated" : "manual";
    return saveGoals(db, {
      effectiveFrom: input.today,
      kcal: goals.kcal,
      proteinG: goals.proteinG,
      carbsG: goals.carbsG,
      fatG: goals.fatG,
      waterMl: goals.waterMl,
      source,
    });
  });
}
