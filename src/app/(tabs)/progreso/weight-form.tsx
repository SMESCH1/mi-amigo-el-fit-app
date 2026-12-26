"use client";

import { useEffect, useId, useRef } from "react";
import { logWeightAction } from "@/server/actions/body";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm } from "@/ui/use-action-form";

/**
 * Registrar el peso de un día (hoy por defecto). La página lo vuelve a montar con `key={today}`: con Activity,
 * la pestaña sigue montada después de medianoche y la fecha tiene que pasar al día nuevo. Después de guardar,
 * el formulario se vacía solo, aunque la lista no cambie (el mismo peso de nuevo).
 */
export function WeightForm({ today }: { today: string }) {
  const { state, pending, saved, onSubmit } = useActionForm(logWeightAction);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (saved) formRef.current?.reset();
  }, [saved]);
  // Ids únicos: Activity deja la ruta escondida en el DOM, y con ids fijos quedarían duplicados.
  const id = useId();
  const kgId = `${id}-kg`;
  const dateId = `${id}-fecha`;
  return (
    <form ref={formRef} onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={kgId} className="etiqueta">
            Peso (kg)
          </label>
          <input id={kgId} name="kg" inputMode="decimal" autoComplete="off" className="campo mt-1 font-dato" />
        </div>
        <div>
          <label htmlFor={dateId} className="etiqueta">
            Fecha del peso
          </label>
          <input id={dateId} name="fecha" type="date" defaultValue={today} max={today} className="campo mt-1" />
        </div>
      </div>
      <button disabled={pending} className="boton">
        Registrar peso
      </button>
      {saved && (
        <p role="status" className="text-[15px] text-texto-2">
          Peso registrado
        </p>
      )}
      <ActionMessage state={state} />
    </form>
  );
}
