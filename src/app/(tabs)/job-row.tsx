"use client";

import Link from "next/link";
import { useId } from "react";
import type { Meal } from "@/db/schema";
import { discardJobAction, retryJobAction } from "@/server/actions/llm";
import { ActionMessage } from "@/ui/components/action-message";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { cargarAManoHref, clipText } from "@/ui/params";
import { useActionForm } from "@/ui/use-action-form";
import type { HoyJob } from "@/ui/view-models/hoy";

/**
 * Un texto que el worker todavía no cargó: "procesando…" o, si falló o espera un reintento, los caminos de la decisión 7.
 * Descartar va en dos pasos, como todo lo que borra datos del usuario; el foco vuelve al título de la comida.
 */
export function JobRow({ date, meal, job }: { date: string; meal: Meal; job: HoyJob }) {
  const textId = useId();
  const retry = useActionForm(retryJobAction);
  const failed = job.status === "failed";
  const stuck = failed || job.waiting;
  const status = failed
    ? "No se pudo interpretar."
    : job.waiting
      ? "Todavía no se pudo interpretar. Se reintenta solo."
      : "procesando…";
  return (
    <div className="fila flex-col items-stretch gap-1 pl-7">
      <div id={textId} className={stuck ? "line-clamp-3 break-words text-base" : "truncate text-base"}>
        “{job.text}”
      </div>
      <p role="status" className={stuck ? "aviso text-[13px]" : "font-dato text-xs text-texto-2"}>
        {status}
      </p>
      {stuck && (
        <div className="flex flex-wrap items-center gap-x-4">
          {failed && (
            <form onSubmit={retry.onSubmit}>
              <input type="hidden" name="id" value={job.id} />
              <button disabled={retry.pending} aria-describedby={textId} className="min-h-11 text-[15px] text-acento">
                Reintentar
              </button>
            </form>
          )}
          <Link
            href={cargarAManoHref(date, meal, job.text)}
            aria-describedby={textId}
            className="inline-flex min-h-11 items-center text-[15px] text-acento"
          >
            Cargar a mano
          </Link>
          <ConfirmDelete
            action={discardJobAction}
            hidden={{ id: String(job.id) }}
            label={`Descartar el texto “${clipText(job.text, 40)}”`}
            actionLabel="Descartar"
            confirmLabel="Sí, descartar"
            onDone={() => document.getElementById(`comida-${meal}`)?.focus()}
          />
        </div>
      )}
      <ActionMessage state={retry.state} />
    </div>
  );
}
