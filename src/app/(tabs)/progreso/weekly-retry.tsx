"use client";

import { retryJobAction } from "@/server/actions/llm";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm } from "@/ui/use-action-form";

/** Reintentar un resumen que falló del todo: vuelve a la cola como nuevo (retryJob sirve para cualquier job fallado). */
export function WeeklyRetry({ jobId }: { jobId: number }) {
  const { state, pending, onSubmit } = useActionForm(retryJobAction);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="id" value={jobId} />
      <button disabled={pending} className="min-h-11 text-[15px] text-acento">
        Reintentar
      </button>
      <ActionMessage state={state} />
    </form>
  );
}
