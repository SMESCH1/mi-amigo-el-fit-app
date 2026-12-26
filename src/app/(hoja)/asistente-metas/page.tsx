import Link from "next/link";
import { Suspense } from "react";
import { todayAR } from "@/lib/dates";
import { requireUser } from "@/server/auth";
import { resetGoalsChatAction } from "@/server/actions/goals-chat";
import { getAppDb } from "@/server/db";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { Loading } from "@/ui/components/loading";
import { SheetHeader } from "@/ui/components/sheet-header";
import { getGoalsChatView } from "@/ui/view-models/asistente-metas";
import { GoalsChat } from "./goals-chat";
import { NumbersCard } from "./numbers-card";

/**
 * Asistente de metas (plan 8). El encabezado y la línea fija van en el shell; lo que lee la base, en <Suspense>
 * después de requireUser().
 */
export default function AsistenteMetasPage() {
  return (
    <>
      <SheetHeader title="Metas con Claude" backHref="/metas" backLabel="Cerrar" />
      <p role="note" className="mb-4 text-[15px] text-texto-2">
        No reemplaza a un profesional de la salud.
      </p>
      <Suspense fallback={<Loading />}>
        <AsistenteMetasContent />
      </Suspense>
    </>
  );
}

async function AsistenteMetasContent() {
  await requireUser();
  const view = getGoalsChatView(getAppDb(), todayAR());
  if (view.status === "sin_datos") {
    return (
      <>
        {view.reason === "perfil" ? (
          <div className="tarjeta flex flex-col gap-3 text-[15px]">
            <p>Para armar tus metas con Claude hacen falta tu perfil y tu peso.</p>
            <Link href="/metas" className="boton-suave">
              Completar el perfil
            </Link>
          </div>
        ) : (
          <p className="tarjeta text-[15px]">El asistente de metas es para mayores de 18 años. Consultá con un profesional de la salud.</p>
        )}
        {/* La charla no se muestra, pero se puede borrar: lo que escribió el usuario no queda sin forma de sacarlo. */}
        {view.hasChat && (
          <ConfirmDelete
            action={resetGoalsChatAction}
            hidden={{}}
            variant="bloque"
            label="Borrar la charla con Claude"
            question="¿Borrar la charla guardada con Claude?"
            confirmLabel="Sí, borrar la charla"
          />
        )}
      </>
    );
  }
  return (
    <>
      <NumbersCard numbers={view.numbers} />
      <GoalsChat view={view} />
    </>
  );
}
