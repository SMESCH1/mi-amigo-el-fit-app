"use client";

import type { Meal } from "@/db/schema";
import { copyMealAction } from "@/server/actions/diary";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm } from "@/ui/use-action-form";

export function CopyYesterday({ date, meal, label }: { date: string; meal: Meal; label: string }) {
  const { state, pending, onSubmit } = useActionForm(copyMealAction);
  return (
    <form onSubmit={onSubmit} className="mb-4">
      <input type="hidden" name="fecha" value={date} />
      <input type="hidden" name="comida" value={meal} />
      <button disabled={pending} className="boton-suave w-full">
        Copiar {label} de ayer
      </button>
      <ActionMessage state={state} tone={!state.ok && state.error.startsWith("No hay nada en ") ? "info" : "error"} />
    </form>
  );
}
