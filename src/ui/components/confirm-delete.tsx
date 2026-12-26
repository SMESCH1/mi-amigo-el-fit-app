"use client";

import { useLayoutEffect, useState } from "react";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm, type FormAction } from "@/ui/use-action-form";

type Props = {
  action: FormAction;
  /** Campos que necesita la acción (ids, fecha). */
  hidden: Record<string, string>;
  /**
   * "fila": nombre accesible del "Borrar" chico de una fila ("Borrar el peso del martes 10 de noviembre").
   * "bloque": texto del botón a todo el ancho ("Borrar alimento").
   */
  label: string;
  /** Pregunta del segundo paso, en la variante "bloque". */
  question?: string;
  variant?: "fila" | "bloque";
  /** Texto visible del primer paso en la variante "fila" ("Borrar" por defecto). El `label` empieza con él. */
  actionLabel?: string;
  /** Texto del botón del segundo paso ("Sí, borrar" por defecto). */
  confirmLabel?: string;
  /** Se llama cuando la acción salió bien, antes de que la fila desaparezca (por ejemplo, para llevar el foco a otro lado). */
  onDone?: () => void;
};

/** Borrar en dos pasos: el primer toque pregunta y recién el segundo borra. */
export function ConfirmDelete({
  action, hidden, label, question, variant = "fila", actionLabel = "Borrar", confirmLabel = "Sí, borrar", onDone,
}: Props) {
  const { state, pending, onSubmit } = useActionForm(async (prev, formData) => {
    const result = await action(prev, formData);
    if (result.ok) onDone?.();
    return result;
  });
  const [asking, setAsking] = useState(false);
  // Activity esconde la ruta sin desmontarla: al esconderla se cierra la pregunta, para no encontrarla abierta al volver.
  useLayoutEffect(() => () => setAsking(false), []);
  const fields = Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);

  if (variant === "bloque") {
    return asking ? (
      <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-3">
        {fields}
        <p role="alert" className="text-[17px] font-semibold">
          {question}
        </p>
        <button disabled={pending} className="boton-peligro w-full">
          {confirmLabel}
        </button>
        <button type="button" onClick={() => setAsking(false)} className="boton-suave w-full">
          Cancelar
        </button>
        <ActionMessage state={state} />
      </form>
    ) : (
      <button type="button" onClick={() => setAsking(true)} className="boton-peligro mt-6 w-full">
        {label}
      </button>
    );
  }

  // "Borrar el peso del martes 10 de noviembre" → "el peso del martes 10 de noviembre", para nombrar los dos botones.
  const what = label.startsWith(`${actionLabel} `) ? label.slice(actionLabel.length + 1) : label;
  const verb = actionLabel.toLowerCase();
  // Márgenes negativos, como .boton-mas: la fila de un renglón mide 46 px (24 de texto + 22 de padding) y no 66.
  // El formulario usa 10 px y no 11: con un error debajo de los botones queda más alto que el texto, y con 11 el
  // borde de arriba de los botones caería justo bajo el separador de la fila (que se pinta encima).
  return asking ? (
    <form onSubmit={onSubmit} className="-my-[10px] flex max-w-[13rem] shrink-0 flex-col items-end gap-1">
      {fields}
      <div className="flex gap-2">
        <button
          type="button"
          autoFocus
          aria-label={`No ${verb} ${what}`}
          onClick={() => setAsking(false)}
          className="boton-suave min-w-11"
        >
          No
        </button>
        <button disabled={pending} aria-label={`${confirmLabel} ${what}`} className="boton-peligro text-[15px]">
          {confirmLabel}
        </button>
      </div>
      <ActionMessage state={state} />
    </form>
  ) : (
    <button type="button" aria-label={label} onClick={() => setAsking(true)} className="-my-[11px] min-h-11 shrink-0 px-1 text-[15px] text-acento">
      {actionLabel}
    </button>
  );
}
