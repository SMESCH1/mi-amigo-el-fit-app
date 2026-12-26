import { Suspense } from "react";
import { suggestMeal, todayAR } from "@/lib/dates";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { Loading } from "@/ui/components/loading";
import { SheetHeader } from "@/ui/components/sheet-header";
import { formatDecimal, formatLongDate } from "@/ui/format";
import { MEAL_LABELS } from "@/ui/labels";
import { hoyHref, pickDate, pickMeal } from "@/ui/params";
import { getHoyView } from "@/ui/view-models/hoy";
import { SaveMealForm } from "./save-meal-form";

export default function GuardarComidaPage(props: PageProps<"/guardar-comida">) {
  return (
    <Suspense fallback={<Loading />}>
      <GuardarComidaContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function GuardarComidaContent({ searchParams }: Pick<PageProps<"/guardar-comida">, "searchParams">) {
  await requireUser();
  const params = await searchParams;
  const date = pickDate(params.fecha, todayAR());
  const meal = pickMeal(params.comida, suggestMeal());
  const entries = getHoyView(getAppDb(), date).meals.find((m) => m.meal === meal)?.entries ?? [];

  return (
    <>
      <SheetHeader title="Guardar comida" backHref={hoyHref(date)} />
      <p className="etiqueta mb-2">
        {MEAL_LABELS[meal]} · {formatLongDate(date)}
      </p>
      {entries.length === 0 ? (
        <p className="text-[15px] text-texto-2">No hay nada cargado en esa comida.</p>
      ) : (
        <>
          <ul className="lista mb-4">
            {entries.map((e) => (
              <li key={e.id} className="fila">
                <span className="text-[17px]">{e.name}</span>
                <span className="font-dato text-[13px] text-texto-2">{formatDecimal(e.grams)} g</span>
              </li>
            ))}
          </ul>
          <SaveMealForm date={date} meal={meal} defaultName={MEAL_LABELS[meal]} />
        </>
      )}
    </>
  );
}
