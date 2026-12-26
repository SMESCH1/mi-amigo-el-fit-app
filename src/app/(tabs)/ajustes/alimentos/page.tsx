import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { BackLink } from "@/ui/components/back-link";
import { Loading } from "@/ui/components/loading";
import { formatInt } from "@/ui/format";
import { SOURCE_LABELS } from "@/ui/labels";
import { alimentoHref, NUEVO_ALIMENTO_HREF } from "@/ui/params";
import { listOwnFoodRows } from "@/ui/view-models/ajustes";

export default function AlimentosPage() {
  return (
    <main>
      <BackLink href="/ajustes" label="Ajustes" />
      <h1 className="mb-4 font-titulo text-[34px] leading-tight tracking-tight">Alimentos propios</h1>
      <Suspense fallback={<Loading />}>
        <AlimentosContent />
      </Suspense>
    </main>
  );
}

async function AlimentosContent() {
  await requireUser();
  const foods = listOwnFoodRows(getAppDb());
  return (
    <>
      <Link href={NUEVO_ALIMENTO_HREF} className="boton mb-4 w-full">
        Nuevo alimento
      </Link>
      {foods.length === 0 ? (
        <p className="text-[15px] text-texto-2">Todavía no creaste alimentos. Se cargan con los valores de la etiqueta, por 100 g.</p>
      ) : (
        <ul className="lista">
          {foods.map((food) => (
            <li key={food.id} className="fila p-0">
              <Link href={alimentoHref(food.id)} className="flex w-full items-center justify-between gap-3 px-4 py-[11px]">
                <span>
                  <span className="block text-base">{food.name}</span>
                  <span className="block font-dato text-[12px] text-texto-2">
                    {[`${formatInt(food.kcal)} kcal/100 g`, food.brand, SOURCE_LABELS[food.source], food.verified ? null : "sin verificar"]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span aria-hidden="true" className="shrink-0 text-[17px] text-texto-2">
                  ›
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
