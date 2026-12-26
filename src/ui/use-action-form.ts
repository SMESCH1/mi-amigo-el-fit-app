"use client";

import { startTransition, useActionState, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { ActionResult } from "@/server/errors";

export type FormAction = (prev: ActionResult, formData: FormData) => Promise<ActionResult>;

const IDLE: ActionResult = { ok: true };

/**
 * useActionState, pero el formulario se envía con onSubmit y no con `<form action>`: con `action`,
 * React resetea los campos después de cada envío, aunque la acción devuelva un error, y se pierde
 * lo que se escribió. El botón que envió (submitter) viaja en el FormData con su name y value.
 *
 * Un envío en curso bloquea los siguientes (doble toque, segundo botón). Si el fetch de la acción
 * falla (TypeError), se muestra un error de conexión; cualquier otro error se relanza tal cual,
 * así no se toca el manejo de redirect y notFound de Next.
 *
 * `submit(formData)` hace lo mismo con un FormData armado a mano.
 */
export function useActionForm(action: FormAction) {
  const [state, dispatch, pending] = useActionState<ActionResult, FormData>(async (prev, formData) => {
    try {
      return await action(prev, formData);
    } catch (error) {
      if (error instanceof TypeError) return { ok: false, error: "No se pudo conectar. Probá de nuevo." };
      throw error;
    }
  }, IDLE);
  const [submitted, setSubmitted] = useState(false);
  const inFlight = useRef(false);
  useEffect(() => {
    if (!pending) inFlight.current = false;
  }, [pending]);
  // Activity esconde la ruta sin desmontarla: al esconderla se borra el "guardado", para no verlo al volver.
  useLayoutEffect(() => () => setSubmitted(false), []);

  /** Envía un FormData armado a mano (la foto de la etiqueta), con el mismo bloqueo del doble envío que onSubmit. */
  function submit(formData: FormData) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitted(true);
    startTransition(() => dispatch(formData));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    submit(new FormData(event.currentTarget, submitter));
  }

  return { state, pending, saved: submitted && !pending && state.ok, onSubmit, submit };
}
