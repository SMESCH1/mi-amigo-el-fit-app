"use client";

import { useId, useOptimistic } from "react";
import { setReminderAction } from "@/server/actions/push";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm } from "@/ui/use-action-form";
import type { ReminderDto } from "@/ui/view-models/ajustes";

/** Qué avisos mandar (plan 6). Se ven siempre, aunque este equipo no tenga los avisos activados. */
export function ReminderToggles({ reminders }: { reminders: ReminderDto[] }) {
  return (
    <ul aria-label="Qué avisos mandar" className="lista mt-2">
      {reminders.map((reminder) => (
        // key fijo: si cambiara con el valor, el interruptor se volvería a montar al guardar y perdería el foco.
        <ReminderToggle key={reminder.kind} reminder={reminder} />
      ))}
    </ul>
  );
}

/**
 * Controlado con useOptimistic: mientras se guarda muestra lo elegido, y al terminar vuelve a `reminder.enabled`, que
 * después del refresh es lo guardado. Si la acción falla, vuelve solo al valor de antes.
 */
function ReminderToggle({ reminder }: { reminder: ReminderDto }) {
  const id = useId();
  const [checked, setChecked] = useOptimistic(reminder.enabled);
  const { state, pending, onSubmit } = useActionForm((prev, formData) => {
    // Dentro de la acción (una transición), antes de cualquier await: así vale el valor optimista.
    setChecked(formData.has("activo"));
    return setReminderAction(prev, formData);
  });
  return (
    <li className="fila flex-col items-stretch gap-1">
      <form onSubmit={onSubmit} className="flex items-center justify-between gap-3">
        <input type="hidden" name="aviso" value={reminder.kind} />
        <label htmlFor={id} className="text-[17px]">
          {reminder.label}
          <span className="block text-[13px] text-texto-2">{reminder.detail}</span>
        </label>
        <input
          id={id}
          type="checkbox"
          role="switch"
          name="activo"
          value="1"
          checked={checked}
          aria-busy={pending}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
          className="size-6 shrink-0 accent-acento"
        />
      </form>
      <ActionMessage state={state} />
    </li>
  );
}
