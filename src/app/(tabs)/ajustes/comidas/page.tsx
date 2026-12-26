import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { BackLink } from "@/ui/components/back-link";
import { Loading } from "@/ui/components/loading";
import { formatDecimal } from "@/ui/format";
import { comidaGuardadaHref } from "@/ui/params";
import { listSavedMealOptions } from "@/ui/view-models/agregar";

export default function ComidasPage() {
  return (
    <main>
      <BackLink href="/ajustes" label="Ajustes" />
      <h1 className="mb-4 font-titulo text-[34px] leading-tight tracking-tight">Comidas guardadas</h1>
      <Suspense fallback={<Loading />}>
        <ComidasContent />
      </Suspense>
    </main>
  );
}

async function ComidasContent() {
  await requireUser();
  const meals = listSavedMealOptions(getAppDb());
  if (meals.length === 0) {
    return <p className="text-[15px] text-texto-2">Todavía no guardaste comidas. Se guardan desde Hoy, con “Guardar como comida”.</p>;
  }
  return (
    <ul className="lista">
      {meals.map((meal) => (
        <li key={meal.id} className="fila p-0">
          <Link href={comidaGuardadaHref(meal.id)} className="flex w-full items-center justify-between gap-3 px-4 py-[11px]">
            <span>
              <span className="block text-[17px]">{meal.name}</span>
              <span className="block font-dato text-[12px] text-texto-2">
                {meal.items.map((item) => `${item.name} ${formatDecimal(item.grams)} g`).join(" · ")}
              </span>
            </span>
            <span aria-hidden="true" className="shrink-0 text-[17px] text-texto-2">
              ›
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
