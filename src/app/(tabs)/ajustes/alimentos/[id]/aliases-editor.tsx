"use client";

import { useId } from "react";
import { addAliasAction, deleteAliasAction } from "@/server/actions/foods";
import { ActionMessage } from "@/ui/components/action-message";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { useActionForm } from "@/ui/use-action-form";

/** Otros nombres con los que la búsqueda encuentra el alimento ("yogurt" para "Yogur casero"). */
export function AliasesEditor({ foodId, aliases }: { foodId: number; aliases: string[] }) {
  const add = useActionForm(addAliasAction);
  // Ids únicos: Activity deja la ruta escondida en el DOM, y con ids fijos quedarían duplicados.
  const id = useId();
  const headingId = `${id}-titulo`;
  const inputId = `${id}-nombre`;
  return (
    <section aria-labelledby={headingId} className="mt-6">
      <h2 id={headingId} className="etiqueta mx-4 mb-1.5">
        Otros nombres
      </h2>
      {aliases.length > 0 && (
        <ul className="lista mb-3">
          {aliases.map((alias) => (
            <li key={alias} className="fila">
              <span>{alias}</span>
              <ConfirmDelete action={deleteAliasAction} hidden={{ foodId: String(foodId), alias }} label={`Borrar el nombre ${alias}`} />
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add.onSubmit} className="tarjeta flex flex-col gap-3">
        <input type="hidden" name="foodId" value={foodId} />
        <div>
          <label htmlFor={inputId} className="etiqueta">
            Otro nombre
          </label>
          <input id={inputId} name="alias" autoComplete="off" className="campo mt-1" />
          <p className="mt-1 text-[13px] text-texto-2">Para encontrarlo en la búsqueda con otra palabra.</p>
        </div>
        <button disabled={add.pending} className="boton-suave">
          Agregar nombre
        </button>
        <ActionMessage state={add.state} />
      </form>
    </section>
  );
}
