"use client";

import { useId } from "react";
import { addServingAction, deleteServingAction } from "@/server/actions/foods";
import { ActionMessage } from "@/ui/components/action-message";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { formatDecimal } from "@/ui/format";
import { useActionForm } from "@/ui/use-action-form";

/** Porciones del alimento ("Pote, 190 g"): aparecen como atajos al cargarlo. */
export function ServingsEditor({ foodId, servings }: { foodId: number; servings: { id: number; label: string; grams: number }[] }) {
  const add = useActionForm(addServingAction);
  // Ids únicos: Activity deja la ruta escondida en el DOM, y con ids fijos quedarían duplicados.
  const id = useId();
  const headingId = `${id}-titulo`;
  const labelId = `${id}-nombre`;
  const gramsId = `${id}-gramos`;
  return (
    <section aria-labelledby={headingId} className="mt-6">
      <h2 id={headingId} className="etiqueta mx-4 mb-1.5">
        Porciones
      </h2>
      {servings.length > 0 && (
        <ul className="lista mb-3">
          {servings.map((s) => (
            <li key={s.id} className="fila">
              <span>
                {s.label} <span className="font-dato text-[15px] text-texto-2">{formatDecimal(s.grams)} g</span>
              </span>
              <ConfirmDelete
                action={deleteServingAction}
                hidden={{ foodId: String(foodId), servingId: String(s.id) }}
                label={`Borrar la porción ${s.label} de ${formatDecimal(s.grams)} g`}
              />
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add.onSubmit} className="tarjeta flex flex-col gap-3">
        <input type="hidden" name="foodId" value={foodId} />
        <div className="grid grid-cols-2 items-end gap-3">
          <div>
            <label htmlFor={labelId} className="etiqueta">
              Nombre de la porción
            </label>
            <input id={labelId} name="label" autoComplete="off" placeholder="Taza" className="campo mt-1" />
          </div>
          <div>
            <label htmlFor={gramsId} className="etiqueta">
              Gramos de la porción
            </label>
            <input id={gramsId} name="grams" inputMode="decimal" autoComplete="off" className="campo mt-1 font-dato" />
          </div>
        </div>
        <button disabled={add.pending} className="boton-suave">
          Agregar porción
        </button>
        <ActionMessage state={add.state} />
      </form>
    </section>
  );
}
