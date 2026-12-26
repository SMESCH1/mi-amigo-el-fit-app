"use client";

import Link from "next/link";
import { useEffect, useId, useRef, type ReactNode, type Ref } from "react";
import { GOALS_CHAT_MAX_TEXT } from "@/lib/goals-chat-limits";
import {
  discardGoalsChatTurnAction, resetGoalsChatAction, saveGoalsChatProposalAction, sendGoalsChatAction,
} from "@/server/actions/goals-chat";
import { retryJobAction } from "@/server/actions/llm";
import { ActionMessage } from "@/ui/components/action-message";
import { AutoRefresh } from "@/ui/components/auto-refresh";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { formatInt, formatLongDate, formatSignedDecimal } from "@/ui/format";
import { OBJECTIVE_SHORT_LABELS } from "@/ui/labels";
import { clipText } from "@/ui/params";
import { useActionForm, type FormAction } from "@/ui/use-action-form";
import type { GoalsChatProposalView, GoalsChatTurnView, GoalsChatView } from "@/ui/view-models/asistente-metas";

type ChatView = Extract<GoalsChatView, { status: "ok" }>;
type Sender = ReturnType<typeof useActionForm>;
type Turn<S extends GoalsChatTurnView["status"]> = Extract<GoalsChatTurnView, { status: S }>;

/** Más seguido que Hoy (5 s): el usuario está mirando la pantalla, esperando la respuesta (como la etiqueta). */
const REFRESH_MS = 2000;

/**
 * El texto del role="status" de la charla, que queda montado entre estados (como `statusText` en suggestions.tsx): así
 * el lector de pantalla anuncia cada cambio. Habla del último mensaje: solo ese puede estar esperando.
 */
function statusText(last: GoalsChatTurnView | undefined): string {
  if (last?.status === "pending") return last.waiting ? "Claude no está disponible ahora. Se reintenta solo." : "Claude está pensando…";
  if (last?.status === "done" && last.reply.proposal?.saved) return "Son tus metas desde hoy.";
  return "";
}

/** Mientras espera, el estado se ve. La confirmación de guardar se ve en la tarjeta, con "Ver en Metas". */
function statusClass(last: GoalsChatTurnView | undefined): string {
  if (last?.status !== "pending") return "sr-only";
  return last.waiting ? "aviso mr-6 mt-3 text-[15px]" : "mr-6 mt-3 text-[15px] text-texto-2";
}

/**
 * Una acción que, si sale, lleva el foco al estado de la charla (por su id: con Activity puede haber otra charla
 * escondida en el DOM). El botón tocado se desmonta, y el foco no tiene que caer en body.
 */
function focusingStatus(action: FormAction, statusId: string): FormAction {
  return async (prev, formData) => {
    const result = await action(prev, formData);
    if (result.ok) document.getElementById(statusId)?.focus();
    return result;
  };
}

function ClaudeBubble({ children, bubbleRef }: { children: ReactNode; bubbleRef?: Ref<HTMLDivElement> }) {
  return (
    <div ref={bubbleRef} tabIndex={bubbleRef ? -1 : undefined} className="tarjeta mr-6">
      <p className="etiqueta">Claude</p>
      {children}
    </div>
  );
}

/**
 * La charla del asistente de metas (plan 8). Cada mensaje es un turno que responde el worker; mientras tanto, "Claude
 * está pensando…" y la pantalla se refresca sola. Las opciones rápidas y el texto mandan lo mismo (sendGoalsChatAction)
 * con un solo useActionForm, así un toque doble no manda dos mensajes. Al mandar, el foco va al estado; cuando llega la
 * respuesta, a la respuesta.
 */
export function GoalsChat({ view }: { view: ChatView }) {
  const statusId = useId();
  const send = useActionForm(focusingStatus(sendGoalsChatAction, statusId));
  const titleId = useId();
  const full = !view.canWrite && view.turnsLeft === 0;
  const last = view.turns.at(-1);
  return (
    <section aria-labelledby={titleId}>
      {view.refreshing && <AutoRefresh everyMs={REFRESH_MS} />}
      <h2 id={titleId} className="mx-4 mb-1.5 font-dato text-xs text-texto-2">
        {view.startedOn ? `Charla del ${formatLongDate(view.startedOn)}` : "Charla"}
      </h2>
      <ol className="flex flex-col gap-3">
        <li>
          <ClaudeBubble>
            <p className="mt-1 text-[17px] font-semibold">{view.firstQuestion.text}</p>
          </ClaudeBubble>
        </li>
        {view.turns.map((turn) => (
          <TurnItem key={turn.id} turn={turn} statusId={statusId} />
        ))}
      </ol>
      <p id={statusId} tabIndex={-1} role="status" data-testid="estado-charla" className={statusClass(last)}>
        {statusText(last)}
      </p>
      {last?.status === "pending" && last.waiting && <DiscardTurn turn={last} />}
      {view.quickOptions.length > 0 && <QuickOptions options={view.quickOptions} send={send} />}
      {/* key: después de cada mensaje, el campo vuelve a montarse vacío. */}
      {view.canWrite && <Composer key={view.turns.length} send={send} turnsLeft={view.turnsLeft} />}
      {full && (
        <p className="mt-3 text-[15px] text-texto-2">La charla llegó al tope de mensajes: guardá la propuesta o empezá de nuevo.</p>
      )}
      <ActionMessage state={send.state} />
      {view.turns.length > 0 && (
        <ConfirmDelete
          action={resetGoalsChatAction}
          hidden={{}}
          variant="bloque"
          label="Empezar de nuevo"
          question="¿Borrar esta charla y empezar de nuevo?"
          confirmLabel="Sí, empezar de nuevo"
        />
      )}
    </section>
  );
}

function QuickOptions({ options, send }: { options: string[]; send: Sender }) {
  return (
    <form onSubmit={send.onSubmit} aria-label="Respuestas rápidas" className="mt-3 flex flex-wrap gap-2">
      {options.map((option) => (
        <button key={option} name="texto" value={option} disabled={send.pending} className="boton-suave">
          {option}
        </button>
      ))}
    </form>
  );
}

function Composer({ send, turnsLeft }: { send: Sender; turnsLeft: number }) {
  const textId = useId();
  const hintId = useId();
  return (
    <form onSubmit={send.onSubmit} className="mt-3 flex flex-col gap-2">
      <label htmlFor={textId} className="etiqueta">
        Tu respuesta
      </label>
      <textarea id={textId} name="texto" rows={2} maxLength={GOALS_CHAT_MAX_TEXT} aria-describedby={hintId} className="campo resize-none" />
      <p id={hintId} className="text-[13px] text-texto-2">
        {turnsLeft <= 3 ? `Te quedan ${turnsLeft} mensajes en esta charla.` : "Contale qué buscás, a qué ritmo y qué te cuesta."}
      </p>
      <button disabled={send.pending} className="boton">
        Enviar
      </button>
    </form>
  );
}

/**
 * Un mensaje y lo que pasó con él. Mientras espera, lo dice el estado de la charla. Cuando llega la respuesta con la
 * pantalla abierta, el foco va a la respuesta (el lector de pantalla la lee); no al abrir la charla con todo respondido.
 */
function TurnItem({ turn, statusId }: { turn: GoalsChatTurnView; statusId: string }) {
  const reply = useRef<HTMLDivElement>(null);
  const wasPending = useRef(turn.status === "pending");
  useEffect(() => {
    if (turn.status === "done" && wasPending.current) reply.current?.focus();
    wasPending.current = turn.status === "pending";
  }, [turn.status]);
  return (
    <li className="flex flex-col gap-2">
      <p className="ml-10 self-end rounded-[10px] border border-linea px-3.5 py-2.5 text-[17px]">
        <span className="sr-only">Vos: </span>
        {turn.text}
      </p>
      {turn.status === "failed" && <TurnFailed turn={turn} statusId={statusId} />}
      {turn.status === "done" && (
        <ClaudeBubble bubbleRef={reply}>
          <p className="mt-1 whitespace-pre-line text-[17px]">{turn.reply.message}</p>
          {turn.reply.question && <p className="mt-2 text-[17px] font-semibold">{turn.reply.question.text}</p>}
          {turn.reply.consult && (
            <p role="note" className="aviso mt-2 text-[15px]">
              Claude sugiere consultar con un profesional de la salud.
            </p>
          )}
          {turn.reply.proposal && <ProposalCard proposal={turn.reply.proposal} />}
        </ClaudeBubble>
      )}
    </li>
  );
}

/** Borrar el último mensaje sin respuesta: en dos pasos, como "Descartar" un texto en Hoy (es lo que escribió el usuario). */
function DiscardTurn({ turn }: { turn: GoalsChatTurnView }) {
  return (
    <div className="mr-6">
      <ConfirmDelete
        action={discardGoalsChatTurnAction}
        hidden={{ id: String(turn.id) }}
        label={`Borrar el mensaje “${clipText(turn.text, 40)}”`}
        actionLabel="Borrar"
        confirmLabel="Sí, borrar"
      />
    </div>
  );
}

function TurnFailed({ turn, statusId }: { turn: Turn<"failed">; statusId: string }) {
  const retry = useActionForm(focusingStatus(retryJobAction, statusId));
  if (!turn.retryable) {
    return (
      <p role="alert" className="aviso mr-6 text-[15px]">
        No se puede leer esta respuesta. Empezá de nuevo.
      </p>
    );
  }
  return (
    <div className="mr-6">
      <p role="alert" className="aviso text-[15px]">
        Claude no pudo responder.
      </p>
      <div className="flex flex-wrap items-center gap-x-4">
        <form onSubmit={retry.onSubmit}>
          <input type="hidden" name="id" value={turn.id} />
          <button disabled={retry.pending} className="min-h-11 text-[15px] text-acento">
            Probar de nuevo
          </button>
        </form>
        <DiscardTurn turn={turn} />
      </div>
      <ActionMessage state={retry.state} />
    </div>
  );
}

function rhythm(weeklyChangeKg: number): string {
  if (weeklyChangeKg === 0) return "Ritmo esperado: sin cambio de peso";
  return `Ritmo esperado: ${formatSignedDecimal(weeklyChangeKg)} kg por semana`;
}

/**
 * La propuesta, con los números que validó el código. Solo la última se guarda, y nada se guarda sin este botón. Una
 * respuesta más nueva (otra propuesta o un "consultá con un profesional") la deja sin "Guardar". Al guardar, el botón
 * se desmonta y el foco va a la confirmación; al abrir la charla con la propuesta ya guardada, no.
 */
function ProposalCard({ proposal }: { proposal: GoalsChatProposalView }) {
  const save = useActionForm(saveGoalsChatProposalAction);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const wasSaved = useRef(proposal.saved);
  useEffect(() => {
    if (proposal.saved && !wasSaved.current) confirmation.current?.focus();
    wasSaved.current = proposal.saved;
  }, [proposal.saved]);
  const rows = [
    { label: "Calorías", value: `${formatInt(proposal.kcal)} kcal`, testId: "propuesta-kcal" },
    { label: "Proteína", value: `${formatInt(proposal.proteinG)} g` },
    { label: "Carbohidratos", value: `${formatInt(proposal.carbsG)} g` },
    { label: "Grasa", value: `${formatInt(proposal.fatG)} g` },
    { label: "Agua", value: `${formatInt(proposal.waterMl)} ml`, testId: "propuesta-agua" },
  ];
  return (
    <div data-testid="propuesta" className="mt-3 rounded-[10px] border border-linea p-3">
      <p className="etiqueta">Propuesta · {OBJECTIVE_SHORT_LABELS[proposal.objective]}</p>
      <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-[15px]">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt>{row.label}</dt>
            <dd data-testid={row.testId} className="text-right font-dato">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 font-dato text-[13px] text-texto-2">{rhythm(proposal.weeklyChangeKg)}. Los carbohidratos los calcula la app.</p>
      {proposal.saved ? (
        <p ref={confirmation} tabIndex={-1} className="mt-2 text-[15px]">
          Son tus metas desde hoy.{" "}
          <Link href="/metas" className="text-acento">
            Ver en Metas
          </Link>
        </p>
      ) : proposal.latest ? (
        <form onSubmit={save.onSubmit} className="mt-2">
          <input type="hidden" name="id" value={proposal.jobId} />
          <button disabled={save.pending} className="boton w-full">
            Guardar estas metas
          </button>
        </form>
      ) : (
        <p className="mt-2 text-[13px] text-texto-2">Hay una respuesta más nueva abajo.</p>
      )}
      <ActionMessage state={save.state} />
    </div>
  );
}
