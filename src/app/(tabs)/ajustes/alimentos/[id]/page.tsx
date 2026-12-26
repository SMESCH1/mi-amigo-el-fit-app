import { notFound } from "next/navigation";
import { Suspense } from "react";
import { describeUsage } from "@/foods/own";
import { deleteFoodAction } from "@/server/actions/foods";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { BackLink } from "@/ui/components/back-link";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { FoodForm } from "@/ui/components/food-form";
import { Loading } from "@/ui/components/loading";
import { ALIMENTOS_HREF, pickId } from "@/ui/params";
import { getOwnFoodView } from "@/ui/view-models/ajustes";
import { AliasesEditor } from "./aliases-editor";
import { ServingsEditor } from "./servings-editor";

type Props = PageProps<"/ajustes/alimentos/[id]">;

export default function AlimentoPage(props: Props) {
  return (
    <main>
      <BackLink href={ALIMENTOS_HREF} label="Alimentos propios" />
      <Suspense fallback={<Loading />}>
        <AlimentoContent params={props.params} />
      </Suspense>
    </main>
  );
}

async function AlimentoContent({ params }: Pick<Props, "params">) {
  await requireUser();
  const id = pickId((await params).id);
  const food = id === null ? null : getOwnFoodView(getAppDb(), id);
  if (!food) notFound();
  const usage = describeUsage(food.usage);
  return (
    <>
      <h1 className="mb-2 font-titulo text-[34px] leading-tight tracking-tight">{food.name}</h1>
      {food.source === "llm" && (
        <p className="mb-3 text-[15px] text-texto-2">
          {food.verified ? "Estimado por Claude y revisado." : "Estimado por Claude, sin verificar. Al guardar los cambios queda verificado."}
        </p>
      )}
      {/* Solo lo que muestra el formulario: el resto del view model no viaja al cliente. */}
      <FoodForm
        initial={{ id: food.id, name: food.name, brand: food.brand, per100g: food.per100g, defaultServingG: food.defaultServingG }}
      />
      {/* key: después de agregar o borrar, el editor vuelve a arrancar con los campos vacíos. Lleva prefijo
          porque los dos son hermanos: sin porciones ni otros nombres, las dos keys serían "" y, con keys
          repetidas, React deja editores viejos en la página. */}
      <ServingsEditor key={`porciones:${food.servings.map((s) => s.id).join("|")}`} foodId={food.id} servings={food.servings} />
      <AliasesEditor key={`nombres:${food.aliases.join("|")}`} foodId={food.id} aliases={food.aliases} />
      {usage ? (
        <p className="mt-6 text-[15px] text-texto-2">Está en {usage}. Para borrarlo, primero sacalo de ahí.</p>
      ) : (
        <ConfirmDelete
          variant="bloque"
          action={deleteFoodAction}
          hidden={{ id: String(food.id) }}
          label="Borrar alimento"
          question="¿Borrar este alimento?"
        />
      )}
    </>
  );
}
