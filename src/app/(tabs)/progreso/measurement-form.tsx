"use client";

import { useEffect, useId, useRef } from "react";
import { logMeasurementAction } from "@/server/actions/body";
import { ActionMessage } from "@/ui/components/action-message";
import { MEASUREMENT_LABELS, MEASUREMENT_UNITS } from "@/ui/labels";
import { useActionForm } from "@/ui/use-action-form";

/** Registrar una medida. Como WeightForm: se vuelve a montar cuando cambia el día y se vacía después de guardar. */
export function MeasurementForm({ today }: { today: string }) {
  const { state, pending, saved, onSubmit } = useActionForm(logMeasurementAction);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (saved) formRef.current?.reset();
  }, [saved]);
  // Ids únicos: Activity deja la ruta escondida en el DOM, y con ids fijos quedarían duplicados.
  const id = useId();
  const typeId = `${id}-tipo`;
  const valueId = `${id}-valor`;
  const dateId = `${id}-fecha`;
  return (
    <form ref={formRef} onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
      <div>
        <label htmlFor={typeId} className="etiqueta">
          Medida
        </label>
        <select id={typeId} name="type" defaultValue="cintura" className="campo mt-1">
          {Object.entries(MEASUREMENT_LABELS).map(([type, label]) => (
            <option key={type} value={type}>
              {label} ({MEASUREMENT_UNITS[type as keyof typeof MEASUREMENT_UNITS]})
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={valueId} className="etiqueta">
            Valor (cm o %)
          </label>
          <input id={valueId} name="value" inputMode="decimal" autoComplete="off" className="campo mt-1 font-dato" />
        </div>
        <div>
          <label htmlFor={dateId} className="etiqueta">
            Fecha de la medida
          </label>
          <input id={dateId} name="fecha" type="date" defaultValue={today} max={today} className="campo mt-1" />
        </div>
      </div>
      <button disabled={pending} className="boton-suave">
        Registrar medida
      </button>
      {saved && (
        <p role="status" className="text-[15px] text-texto-2">
          Medida registrada
        </p>
      )}
      <ActionMessage state={state} />
    </form>
  );
}
