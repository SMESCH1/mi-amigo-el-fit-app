import Link from "next/link";
import { Suspense } from "react";
import { todayAR } from "@/lib/dates";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { Loading } from "@/ui/components/loading";
import { formatInt } from "@/ui/format";
import { ASISTENTE_METAS_HREF } from "@/ui/params";
import { getMetasView } from "@/ui/view-models/metas";
import { Breakdown } from "./breakdown";
import { GoalsForm } from "./goals-form";
import { ProfileForm } from "./profile-form";

export default function MetasPage() {
  return (
    <main>
      <Link href="/ajustes" className="inline-flex min-h-11 items-center text-[17px] text-acento">
        ‹ Ajustes
      </Link>
      <h1 className="mb-4 font-titulo text-[34px] leading-tight tracking-tight">Metas</h1>
      <Suspense fallback={<Loading />}>
        <MetasContent />
      </Suspense>
    </main>
  );
}

async function MetasContent() {
  await requireUser();
  const view = getMetasView(getAppDb(), todayAR());
  return (
    <>
      <ProfileForm
        profile={view.profile}
        weightKg={view.latestWeightDate === view.today ? view.weightKg : null}
        lastWeight={view.weightKg !== null && view.latestWeightDate !== view.today && view.latestWeightDate ? { kg: view.weightKg, date: view.latestWeightDate } : null}
      />
      <div className="mt-6">
        <Link href={ASISTENTE_METAS_HREF} className="boton-suave w-full">
          Armar mis metas con Claude
        </Link>
        <p className="mx-4 mt-1.5 text-[13px] text-texto-2">Te pregunta qué buscás y te propone metas. Los números los calcula la app.</p>
      </div>
      {view.profile && view.suggestion ? (
        <>
          <Breakdown suggestion={view.suggestion} objective={view.profile.objective} />
          {view.measured && (
            <p className="mx-4 mt-1.5 text-[13px] text-texto-2">
              Con tu peso y lo que registraste, tu gasto da {formatInt(view.measured.tdee)} kcal, no{" "}
              {formatInt(view.measured.formulaTdee)}. Lo usa el asistente, y en{" "}
              <Link href="/progreso" className="text-acento">
                Progreso
              </Link>{" "}
              podés ajustar tus metas con él.
            </p>
          )}
        </>
      ) : (
        <p className="mt-6 text-[15px] text-texto-2">Completá tu perfil para ver las metas sugeridas.</p>
      )}
      {/* key: si cambia la sugerencia (otro perfil o peso), el formulario se vuelve a armar con los valores nuevos. */}
      <GoalsForm key={JSON.stringify(view.suggestion)} current={view.current} suggestion={view.suggestion} />
    </>
  );
}
