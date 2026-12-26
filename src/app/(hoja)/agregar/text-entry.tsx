"use client";

import { useEffect, useId, useLayoutEffect, useRef, type FormEvent } from "react";
import type { Meal } from "@/db/schema";
import { createParseJobAction } from "@/server/actions/llm";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm } from "@/ui/use-action-form";

/**
 * Texto libre (spec 6.1): se guarda como job y lo interpreta el worker. Las entradas llegan "sin revisar".
 * Los atajos (plan 9) se cargan al instante, sin Claude.
 */
export function TextEntry({ date, meal }: { date: string; meal: Meal }) {
  const { state, pending, onSubmit } = useActionForm(createParseJobAction);
  const textId = useId();
  const hintId = useId();
  const shortcutsId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  // Si el último envío salió bien: la acción redirige a Hoy y no devuelve nada; un error sí vuelve como estado.
  const sent = useRef(false);
  useEffect(() => {
    if (!state.ok) sent.current = false;
  }, [state]);
  // H17 (revisión del plan 9): Activity esconde la hoja sin desmontarla. Si el texto volviera a aparecer, otro
  // "Interpretar" cargaría el atajo de nuevo, en "ok". En WebKit no se reprodujo (el redirect es replace y
  // FreshOnNavigate remonta la hoja), pero no depende de eso: después de un envío que salió bien, al esconderla se vacía.
  // Con un error, el texto queda para corregirlo.
  useLayoutEffect(() => {
    const form = formRef.current;
    return () => {
      if (sent.current) form?.reset();
      sent.current = false;
    };
  }, []);

  function send(event: FormEvent<HTMLFormElement>) {
    sent.current = true;
    onSubmit(event);
  }

  return (
    <form ref={formRef} onSubmit={send} className="tarjeta flex flex-col gap-3">
      <input type="hidden" name="fecha" value={date} />
      <input type="hidden" name="comida" value={meal} />
      <div>
        <label htmlFor={textId} className="etiqueta">
          ¿Qué comiste?
        </label>
        <textarea
          id={textId}
          name="texto"
          rows={3}
          maxLength={300}
          aria-describedby={`${hintId} ${shortcutsId}`}
          placeholder="2 empanadas de carne y una coca de 500"
          className="campo mt-1 resize-none"
        />
        <p id={hintId} className="mt-1 text-[13px] text-texto-2">
          Lo interpreta Claude en unos segundos. Las entradas quedan sin revisar hasta que las mires.
        </p>
        <p id={shortcutsId} className="mt-1 text-[13px] text-texto-2">
          Sin Claude y al instante: «lo mismo que ayer», el nombre de una comida guardada, o un alimento tuyo con los gramos
          («200 g de …») o con su porción habitual.
        </p>
      </div>
      <button disabled={pending} className="boton">
        Interpretar
      </button>
      <ActionMessage state={state} />
    </form>
  );
}
