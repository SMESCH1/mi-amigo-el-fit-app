import { notFound } from "next/navigation";
import { Suspense } from "react";
import { suggestMeal, todayAR } from "@/lib/dates";
import { addEntryAction, changeEntryFoodAction } from "@/server/actions/diary";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { GramsForm } from "@/ui/components/grams-form";
import { Loading } from "@/ui/components/loading";
import { SheetHeader } from "@/ui/components/sheet-header";
import { MEAL_LABELS } from "@/ui/labels";
import { agregarHref, cambiarAlimentoHref, pickDate, pickId, pickMeal } from "@/ui/params";
import { getFoodForAdd } from "@/ui/view-models/agregar";
import { getReplaceTarget } from "@/ui/view-models/entrada";

type Props = PageProps<"/agregar/[foodId]">;

export default function AgregarAlimentoPage(props: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <AgregarAlimentoContent params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

async function AgregarAlimentoContent({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  await requireUser();
  const { foodId } = await params;
  const query = await searchParams;
  const id = pickId(foodId);
  const food = id === null ? null : getFoodForAdd(getAppDb(), id);
  if (!food) notFound();
  const entryId = pickId(query.entrada);
  // Con un `?entrada=` inválido no se cae al modo agregar: crearía una entrada nueva en vez de cambiarla.
  if (query.entrada !== undefined && entryId === null) notFound();
  if (entryId !== null) {
    const target = getReplaceTarget(getAppDb(), entryId);
    if (!target) notFound();
    return (
      <>
        <SheetHeader title="Cambiar alimento" backHref={cambiarAlimentoHref(target.id)} backLabel="Atrás" />
        <h2 className="font-titulo text-[28px] leading-tight">{food.name}</h2>
        {food.brand && <p className="text-[15px] text-texto-2">{food.brand}</p>}
        <p className="etiqueta mt-1">En lugar de {target.foodName}</p>
        <GramsForm
          action={changeEntryFoodAction}
          per100g={food.per100g}
          servings={food.servings}
          defaultGrams={target.grams}
          submitLabel="Cambiar"
          hidden={{ id: String(target.id), foodId: String(food.id) }}
        />
      </>
    );
  }
  const date = pickDate(query.fecha, todayAR());
  const meal = pickMeal(query.comida, suggestMeal());

  return (
    <>
      <SheetHeader title={MEAL_LABELS[meal]} backHref={agregarHref(date, meal)} backLabel="Atrás" />
      <h2 className="font-titulo text-[28px] leading-tight">{food.name}</h2>
      {food.brand && <p className="text-[15px] text-texto-2">{food.brand}</p>}
      <GramsForm
        action={addEntryAction}
        per100g={food.per100g}
        servings={food.servings}
        defaultGrams={food.defaultGrams}
        submitLabel="Agregar"
        hidden={{ fecha: date, comida: meal, foodId: String(food.id) }}
      />
    </>
  );
}
