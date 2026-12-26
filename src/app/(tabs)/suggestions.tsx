"use client";

import { useEffect, useId, useRef } from "react";
import { applySuggestionAction, createSuggestJobAction, discardSuggestionAction, retryJobAction } from "@/server/actions/llm";
import { ActionMessage } from "@/ui/components/action-message";
import { formatDecimal, formatInt } from "@/ui/format";
import { MEAL_WITH_ARTICLE } from "@/ui/labels";
import { useActionForm } from "@/ui/use-action-form";
import type { HoySuggestion, HoySuggestionOption } from "@/ui/view-models/hoy";

/**
 * Después de "Descartar", el foco va a "¿Qué como?". El botón aparece recién cuando se va la tarjeta: la tarjeta deja el
 * pedido y el botón lo toma al montarse. Vence a los 10 segundos, así un botón que aparece más tarde (por ejemplo,
 * mañana) no se lleva el foco.
 */
const focusAfterDiscard = { until: 0 };
const FOCUS_WINDOW_MS = 10_000;
const SUGGEST_BUTTON_ID = "que-como";

function focusSuggestButtonAfterDiscard() {
  // Si el botón ya está (el refresh llegó antes que el resultado de la acción), se enfoca ahora.
  const button = document.getElementById(SUGGEST_BUTTON_ID);
  if (button) button.focus();
  else focusAfterDiscard.until = Date.now() + FOCUS_WINDOW_MS;
}

/** "¿Qué como?" (plan 6): una llamada a Claude por toque, nunca automática. */
export function SuggestButton({ date }: { date: string }) {
  const { state, pending, onSubmit } = useActionForm(createSuggestJobAction);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (Date.now() > focusAfterDiscard.until) return;
    focusAfterDiscard.until = 0;
    button.current?.focus();
  }, []);
  return (
    <form onSubmit={onSubmit} className="mb-3.5">
      <input type="hidden" name="fecha" value={date} />
      <button ref={button} id={SUGGEST_BUTTON_ID} disabled={pending} className="boton-suave w-full">
        ¿Qué como?
      </button>
      <ActionMessage state={state} />
    </form>
  );
}

/** El texto del estado, para el role="status" que queda montado mientras está la tarjeta. */
function statusText(suggestion: HoySuggestion): string {
  switch (suggestion.status) {
    case "pending":
      return suggestion.waiting ? "Claude no está disponible ahora. Se reintenta solo." : "Buscando opciones…";
    case "failed":
      return "No se pudieron armar opciones.";
    case "done": {
      if (suggestion.reason === "meta_cumplida") return "Ya llegaste a la meta de hoy.";
      const n = suggestion.options.length;
      if (n === 0) return "Todavía no hay alimentos tuyos para armar opciones. Cargá algunas comidas y probá de nuevo.";
      return n === 1 ? "Lista 1 opción" : `Listas ${n} opciones`;
    }
  }
}

function statusClass(suggestion: HoySuggestion): string {
  if (suggestion.status === "done" && suggestion.options.length > 0) return "sr-only"; // la lista ya se ve
  if (suggestion.status === "failed" || (suggestion.status === "pending" && suggestion.waiting)) return "aviso mt-2 text-[15px]";
  if (suggestion.status === "pending") return "mt-2 text-[15px] text-texto-2";
  return "mt-2 text-[15px]";
}

/**
 * Las opciones para cerrar el día. Mientras el worker trabaja, "Buscando opciones…" (Hoy se refresca sola con
 * JobsWatcher). "Descartar" va en un toque: borra opciones generadas, no datos del usuario.
 *
 * El role="status" y el título quedan montados entre estados: el lector de pantalla anuncia cada cambio, y cuando
 * aparecen las opciones el foco va al título. Lo de cada estado (botones y sus errores) se vuelve a montar con un key.
 */
export function SuggestionCard({ suggestion }: { suggestion: HoySuggestion }) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const ready = suggestion.status === "done" && suggestion.options.length > 0;
  // Solo cuando aparecen mientras la tarjeta está a la vista, no al abrir Hoy con las opciones ya listas.
  const wasReady = useRef(ready);
  useEffect(() => {
    if (ready && !wasReady.current) title.current?.focus();
    wasReady.current = ready;
  }, [ready]);
  return (
    <section aria-labelledby={titleId} data-testid="sugerencias" data-comida={suggestion.meal} className="tarjeta mb-3.5">
      <h2 id={titleId} ref={title} tabIndex={-1} className="etiqueta">
        Para {MEAL_WITH_ARTICLE[suggestion.meal]}
      </h2>
      <p role="status" className={statusClass(suggestion)}>
        {statusText(suggestion)}
      </p>
      <SuggestionBody key={suggestion.status} suggestion={suggestion} />
    </section>
  );
}

function SuggestionBody({ suggestion }: { suggestion: HoySuggestion }) {
  const discard = useActionForm(async (prev, formData) => {
    const result = await discardSuggestionAction(prev, formData);
    if (result.ok) focusSuggestButtonAfterDiscard();
    return result;
  });
  const retry = useActionForm(retryJobAction);
  const discardButton = (
    <form onSubmit={discard.onSubmit}>
      <input type="hidden" name="id" value={suggestion.id} />
      <button disabled={discard.pending} className="min-h-11 text-[15px] text-texto-2">
        Descartar
      </button>
    </form>
  );
  return (
    <>
      {suggestion.status === "pending" && suggestion.waiting && discardButton}
      {suggestion.status === "failed" && (
        <div className="flex flex-wrap items-center gap-x-4">
          {suggestion.retryable && (
            <form onSubmit={retry.onSubmit}>
              <input type="hidden" name="id" value={suggestion.id} />
              <button disabled={retry.pending} className="min-h-11 text-[15px] text-acento">
                Probar de nuevo
              </button>
            </form>
          )}
          {discardButton}
        </div>
      )}
      {suggestion.status === "done" && suggestion.options.length === 0 && discardButton}
      {suggestion.status === "done" && suggestion.options.length > 0 && (
        <>
          <p className="mt-1 font-dato text-[13px] text-texto-2">Te quedaban {formatInt(suggestion.remainingKcal)} kcal</p>
          <ul className="mt-2">
            {suggestion.options.map((option, index) => (
              <SuggestionOption key={index} jobId={suggestion.id} index={index} meal={suggestion.meal} option={option} />
            ))}
          </ul>
          {discardButton}
        </>
      )}
      <ActionMessage state={discard.state} />
      <ActionMessage state={retry.state} />
    </>
  );
}

function SuggestionOption({
  jobId, index, meal, option,
}: { jobId: number; index: number; meal: HoySuggestion["meal"]; option: HoySuggestionOption }) {
  const { state, pending, onSubmit } = useActionForm(async (prev, formData) => {
    const result = await applySuggestionAction(prev, formData);
    // La tarjeta desaparece al cargar: el foco va a la comida, donde quedaron las entradas.
    if (result.ok) document.getElementById(`comida-${meal}`)?.focus();
    return result;
  });
  return (
    <li data-testid={`opcion-${index}`} className="border-t border-linea py-3 first:border-t-0 first:pt-0">
      <h3 className="text-[17px] font-semibold">{option.title}</h3>
      <ul className="mt-1 text-[15px]">
        {option.items.map((item, i) => (
          <li key={i} data-testid="opcion-item">
            {item.name} <span className="font-dato text-[13px] text-texto-2">{formatDecimal(item.grams)} g</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 font-dato text-[13px] text-texto-2">
        {formatInt(option.kcal)} kcal · {formatDecimal(option.proteinG)} g de proteína
      </p>
      <form onSubmit={onSubmit} className="mt-2">
        <input type="hidden" name="id" value={jobId} />
        <input type="hidden" name="opcion" value={index} />
        <button disabled={pending} aria-label={`Cargar ${option.title}`} className="boton-suave">
          Cargar
        </button>
      </form>
      <ActionMessage state={state} />
    </li>
  );
}
