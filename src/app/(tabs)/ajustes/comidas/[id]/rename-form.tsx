"use client";

import { useId } from "react";
import { renameSavedMealAction } from "@/server/actions/saved-meals";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm } from "@/ui/use-action-form";

export function RenameForm({ id, name }: { id: number; name: string }) {
  const { state, pending, saved, onSubmit } = useActionForm(renameSavedMealAction);
  // Id único: Activity deja la ruta escondida en el DOM, y con un id fijo quedaría duplicado.
  const inputId = useId();
  return (
    <form onSubmit={onSubmit} className="tarjeta flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <div>
        <label htmlFor={inputId} className="etiqueta">
          Nombre
        </label>
        <input id={inputId} name="name" defaultValue={name} maxLength={60} autoComplete="off" className="campo mt-1" />
      </div>
      <button disabled={pending} className="boton-suave">
        Cambiar nombre
      </button>
      {saved && (
        <p role="status" className="text-[15px] text-texto-2">
          Nombre cambiado
        </p>
      )}
      <ActionMessage state={state} />
    </form>
  );
}
