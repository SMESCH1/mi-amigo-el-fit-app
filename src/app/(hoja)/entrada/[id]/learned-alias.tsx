"use client";

import { deleteLearnedAliasAction } from "@/server/actions/foods";
import { ActionMessage } from "@/ui/components/action-message";
import { useActionForm } from "@/ui/use-action-form";
import type { LearnedNotice } from "@/ui/view-models/entrada";

/**
 * Plan 9, H13: después de "Cambiar alimento", qué nombre aprendió la app y un "Deshacer" que lo borra. Aprender cambia lo
 * que devuelve la búsqueda (y los candidatos que recibe Claude), así que no pasa en silencio.
 */
export function LearnedAlias({ notice }: { notice: LearnedNotice }) {
  const undo = useActionForm(deleteLearnedAliasAction);
  // Después de deshacer, el servidor manda active: false y queda la confirmación.
  if (!notice.active) {
    return undo.saved ? (
      <p role="status" className="mt-3 text-[15px] text-texto-2">
        Listo: «{notice.alias}» ya no es otro nombre de {notice.foodName}.
      </p>
    ) : null;
  }
  return (
    <form onSubmit={undo.onSubmit} className="tarjeta mt-3 text-[15px]">
      <input type="hidden" name="foodId" value={notice.foodId} />
      <input type="hidden" name="alias" value={notice.alias} />
      <div className="flex items-center justify-between gap-3">
        <p role="status">
          Aprendí «{notice.alias}» para {notice.foodName}. La próxima vez la búsqueda lo encuentra con ese nombre.
        </p>
        <button disabled={undo.pending} className="boton-suave shrink-0">
          Deshacer
        </button>
      </div>
      <ActionMessage state={undo.state} />
    </form>
  );
}
