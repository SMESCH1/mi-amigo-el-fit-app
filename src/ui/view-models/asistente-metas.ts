import "server-only";
import type { Db } from "@/db/client";
import type { Objective } from "@/db/schema";
import { GOALS_CHAT_MAX_TURNS } from "@/lib/goals-chat-limits";
import { GOALS_CHAT_MIN_AGE, latestGoalsChatProposal, listGoalsChat } from "@/llm/goals-chat";
import { FIRST_QUESTION, parseGoalsChatResult, type GoalsChatQuestion } from "@/llm/goals-chat-reply";
import type { LlmJob } from "@/llm/jobs";
import type { TdeeConfidence } from "@/nutrition/adaptive-tdee";
import { LOW_BMI, type BmiCategory } from "@/nutrition/body";
import { getBodyNumbers, getGoalsForDate, type Goals } from "@/profile/service";
import { isWaiting, refreshes } from "@/ui/view-models/hoy";

export type { GoalsChatQuestion };

/** Los números del código que se muestran arriba de la charla (plan 8). */
export type GoalsChatNumbersView = {
  ageYears: number;
  heightCm: number;
  weightKg: number;
  bmi: number;
  bmiCategory: BmiCategory;
  bmr: number;
  /** El gasto que usa el asistente: el medido si hay (plan 11) o el de la fórmula. */
  tdee: number;
  formulaTdee: number;
  /** Con qué se midió el gasto, o null si es el de la fórmula. */
  measured: { windowDays: number; confidence: TdeeConfidence } | null;
  /** IMC menor a 18,5: la pantalla sugiere consultar con un profesional. */
  lowBmi: boolean;
};

export type GoalsChatProposalView = {
  jobId: number;
  objective: Objective;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl: number;
  weeklyChangeKg: number;
  /**
   * La última propuesta de la charla: la única que se puede guardar. Ninguna lo es si después vino una respuesta que
   * pide consultar con un profesional (latestGoalsChatProposal).
   */
  latest: boolean;
  /** Ya son las metas de hoy, con ese objetivo en el perfil. */
  saved: boolean;
};

export type GoalsChatReplyView = {
  message: string;
  question: GoalsChatQuestion | null;
  proposal: GoalsChatProposalView | null;
  /** Claude sugirió consultar con un profesional. */
  consult: boolean;
};

/**
 * Un mensaje del usuario y lo que pasó con él. "pending" incluye el que corre; `waiting`, como en Hoy (esperando un
 * reintento). Una "failed" con `retryable` en false es una respuesta guardada que no se puede leer: solo queda
 * "Empezar de nuevo". El error interno no llega a la pantalla.
 */
export type GoalsChatTurnView =
  | { id: number; text: string; status: "pending"; waiting: boolean }
  | { id: number; text: string; status: "failed"; retryable: boolean }
  | { id: number; text: string; status: "done"; reply: GoalsChatReplyView };

export type GoalsChatView =
  /** hasChat: queda una charla guardada (se borró el peso, por ejemplo). La hoja ofrece borrarla. */
  | { status: "sin_datos"; reason: "perfil" | "menor"; hasChat: boolean }
  | {
      status: "ok";
      numbers: GoalsChatNumbersView;
      firstQuestion: GoalsChatQuestion;
      turns: GoalsChatTurnView[];
      /** El día del primer mensaje, o null sin charla. */
      startedOn: string | null;
      /** Se puede escribir: sin mensajes, o con el último respondido y por debajo del tope. */
      canWrite: boolean;
      turnsLeft: number;
      /** Las opciones de la última pregunta (la del código, sin mensajes), si se puede escribir. */
      quickOptions: string[];
      /** Claude está respondiendo, o el turno espera su primer intento: la pantalla se refresca sola. */
      refreshing: boolean;
    };

type GoalsValues = Pick<Goals, "kcal" | "proteinG" | "carbsG" | "fatG" | "waterMl">;
const sameGoals = (a: GoalsValues, b: GoalsValues) =>
  a.kcal === b.kcal && a.proteinG === b.proteinG && a.carbsG === b.carbsG && a.fatG === b.fatG && a.waterMl === b.waterMl;

function toTurn(job: LlmJob, now: Date, latestId: number | null, current: Goals | undefined, objective: Objective): GoalsChatTurnView {
  const base = { id: job.id, text: job.inputText };
  if (job.status === "failed") return { ...base, status: "failed", retryable: true };
  if (job.status !== "done") return { ...base, status: "pending", waiting: isWaiting(job, now) };
  const result = parseGoalsChatResult(job.resultJson);
  // Un resultado que no se puede leer: retryJob no toma un done, así que no se ofrece "Probar de nuevo".
  if (!result) return { ...base, status: "failed", retryable: false };
  const p = result.proposal;
  return {
    ...base,
    status: "done",
    reply: {
      message: result.message,
      question: result.question,
      consult: result.consult,
      proposal: p
        ? {
            jobId: job.id,
            objective: p.objective,
            kcal: p.kcal,
            proteinG: p.proteinG,
            carbsG: p.carbsG,
            fatG: p.fatG,
            waterMl: p.waterMl,
            weeklyChangeKg: p.weeklyChangeKg,
            latest: job.id === latestId,
            saved: current !== undefined && sameGoals(current, p) && objective === p.objective,
          }
        : null,
    },
  };
}

/** Todo lo que muestra el asistente de metas (plan 8), sin filas completas de la base. */
export function getGoalsChatView(db: Db, today: string, now: Date = new Date()): GoalsChatView {
  const numbers = getBodyNumbers(db, today);
  const jobs = listGoalsChat(db);
  if (!numbers) return { status: "sin_datos", reason: "perfil", hasChat: jobs.length > 0 };
  if (numbers.ageYears < GOALS_CHAT_MIN_AGE) return { status: "sin_datos", reason: "menor", hasChat: jobs.length > 0 };
  const latestId = latestGoalsChatProposal(db)?.jobId ?? null;
  const current = getGoalsForDate(db, today);
  const turns = jobs.map((job) => toTurn(job, now, latestId, current, numbers.objective));
  const last = jobs.at(-1);
  const canWrite = (last === undefined || last.status === "done") && jobs.length < GOALS_CHAT_MAX_TURNS;
  const lastTurn = turns.at(-1);
  let quickOptions: string[] = [];
  if (canWrite) {
    if (!lastTurn) quickOptions = FIRST_QUESTION.options;
    else if (lastTurn.status === "done") quickOptions = lastTurn.reply.question?.options ?? [];
  }
  return {
    status: "ok",
    numbers: {
      ageYears: numbers.ageYears,
      heightCm: numbers.heightCm,
      weightKg: numbers.weightKg,
      bmi: numbers.bmi,
      bmiCategory: numbers.bmiCategory,
      bmr: numbers.bmr,
      tdee: numbers.tdee,
      formulaTdee: numbers.formulaTdee,
      measured: numbers.measured,
      lowBmi: numbers.bmi < LOW_BMI,
    },
    firstQuestion: FIRST_QUESTION,
    turns,
    startedOn: jobs[0]?.date ?? null,
    canWrite,
    turnsLeft: Math.max(0, GOALS_CHAT_MAX_TURNS - jobs.length),
    quickOptions,
    refreshing: last !== undefined && refreshes(last, now),
  };
}
