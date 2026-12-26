"use client";

import type { Meal } from "@/db/schema";
import { saveMealAction } from "@/server/actions/saved-meals";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm } from "@/ui/use-action-form";

export function SaveMealForm({ date, meal, defaultName }: { date: string; meal: Meal; defaultName: string }) {
  const { state, pending, onSubmit } = useActionForm(saveMealAction);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="fecha" value={date} />
      <input type="hidden" name="comida" value={meal} />
      <label htmlFor="nombre" className="etiqueta">
        Nombre
      </label>
      <input id="nombre" name="name" defaultValue={defaultName} required maxLength={60} autoComplete="off" className="campo mt-1" />
      <button disabled={pending} className="boton mt-4 w-full">
        Guardar
      </button>
      <ActionMessage state={state} />
    </form>
  );
}
