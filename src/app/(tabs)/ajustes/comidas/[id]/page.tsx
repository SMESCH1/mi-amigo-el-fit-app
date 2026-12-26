import { notFound } from "next/navigation";
import { Suspense } from "react";
import { deleteSavedMealAction } from "@/server/actions/saved-meals";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { BackLink } from "@/ui/components/back-link";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { Loading } from "@/ui/components/loading";
import { formatDecimal } from "@/ui/format";
import { COMIDAS_HREF, pickId } from "@/ui/params";
import { getSavedMealView } from "@/ui/view-models/ajustes";
import { RenameForm } from "./rename-form";

type Props = PageProps<"/ajustes/comidas/[id]">;

export default function ComidaGuardadaPage(props: Props) {
  return (
    <main>
      <BackLink href={COMIDAS_HREF} label="Comidas guardadas" />
      <Suspense fallback={<Loading />}>
        <ComidaGuardadaContent params={props.params} />
      </Suspense>
    </main>
  );
}

async function ComidaGuardadaContent({ params }: Pick<Props, "params">) {
  await requireUser();
  const id = pickId((await params).id);
  const meal = id === null ? null : getSavedMealView(getAppDb(), id);
  if (!meal) notFound();
  return (
    <>
      <h1 className="mb-4 font-titulo text-[34px] leading-tight tracking-tight">{meal.name}</h1>
      <RenameForm id={meal.id} name={meal.name} />
      <h2 className="etiqueta mx-4 mt-6 mb-1.5">Qué tiene</h2>
      <ul className="lista">
        {meal.items.map((item, i) => (
          <li key={i} className="fila">
            <span>{item.name}</span>
            <span className="font-dato text-[15px] text-texto-2">{formatDecimal(item.grams)} g</span>
          </li>
        ))}
      </ul>
      <ConfirmDelete
        variant="bloque"
        action={deleteSavedMealAction}
        hidden={{ id: String(meal.id) }}
        label="Borrar comida guardada"
        question="¿Borrar esta comida guardada? Lo que ya cargaste en el diario no cambia."
      />
    </>
  );
}
