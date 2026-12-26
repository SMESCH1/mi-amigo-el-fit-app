"use client";

import { confirmEntryAction, deleteEntryAction } from "@/server/actions/diary";
import { ActionMessage } from "@/ui/components/action-message";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { useActionForm } from "@/ui/use-action-form";

export function EntryActions({ id, needsReview }: { id: number; needsReview: boolean }) {
  const confirm = useActionForm(confirmEntryAction);
  return (
    <div className="mt-6 flex flex-col gap-3">
      {needsReview && (
        <form onSubmit={confirm.onSubmit}>
          <input type="hidden" name="id" value={id} />
          <button disabled={confirm.pending} className="boton-suave w-full">
            Confirmar
          </button>
          <ActionMessage state={confirm.state} />
        </form>
      )}
      <ConfirmDelete variant="bloque" action={deleteEntryAction} hidden={{ id: String(id) }} label="Borrar" question="¿Borrar esta entrada?" />
    </div>
  );
}
