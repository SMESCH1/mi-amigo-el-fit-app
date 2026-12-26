import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { suggestMeal, todayAR } from "@/lib/dates";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { Loading } from "@/ui/components/loading";
import { SheetHeader } from "@/ui/components/sheet-header";
import { formatLongDate } from "@/ui/format";
import { MEAL_LABELS } from "@/ui/labels";
import { agregarHref, entradaHref, hoyHref, pickDate, pickId, pickMeal, pickQuery } from "@/ui/params";
import { listSavedMealOptions, suggestFoods } from "@/ui/view-models/agregar";
import { getReplaceTarget } from "@/ui/view-models/entrada";
import { BarcodeScanner } from "./barcode-scanner";
import { CopyYesterday } from "./copy-yesterday";
import { FoodSearch } from "./food-search";
import { SavedMealsList } from "./saved-meals-list";
import { TextEntry } from "./text-entry";

const TABS = [
  { key: "buscar", label: "Buscar" },
  { key: "escanear", label: "Escanear" },
  { key: "texto", label: "Texto" },
  { key: "guardadas", label: "Guardadas" },
] as const;

export default function AgregarPage(props: PageProps<"/agregar">) {
  return (
    <Suspense fallback={<Loading />}>
      <AgregarContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function AgregarContent({ searchParams }: Pick<PageProps<"/agregar">, "searchParams">) {
  await requireUser();
  const params = await searchParams;
  const db = getAppDb();
  const entryId = pickId(params.entrada);
  // Con un `?entrada=` inválido no se cae al modo agregar: crearía una entrada nueva en vez de cambiarla.
  if (params.entrada !== undefined && entryId === null) notFound();
  if (entryId !== null) {
    const target = getReplaceTarget(db, entryId);
    if (!target) notFound();
    return (
      <>
        <SheetHeader title="Cambiar alimento" backHref={entradaHref(target.id)} />
        <p className="etiqueta -mt-2 mb-3 text-center">En lugar de {target.foodName}</p>
        <FoodSearch date={target.date} meal={target.meal} initial={suggestFoods(db)} entryId={target.id} />
      </>
    );
  }
  const date = pickDate(params.fecha, todayAR());
  const meal = pickMeal(params.comida, suggestMeal());
  const vista = params.vista === "guardadas" || params.vista === "escanear" || params.vista === "texto" ? params.vista : "buscar";

  return (
    <>
      <SheetHeader title={MEAL_LABELS[meal]} backHref={hoyHref(date)} />
      <p className="etiqueta -mt-2 mb-3 text-center">{formatLongDate(date)}</p>
      <nav aria-label="Cómo cargar" className="mb-3 grid grid-cols-4 rounded-[10px] bg-linea/60 p-0.5 text-center text-[15px]">
        {TABS.map(({ key, label }) => (
          <Link
            key={key}
            href={agregarHref(date, meal, key === "buscar" ? undefined : key)}
            aria-current={vista === key ? "page" : undefined}
            className={`inline-flex min-h-11 items-center justify-center rounded-lg ${vista === key ? "bg-tarjeta font-semibold" : "text-texto-2"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {(vista === "buscar" || vista === "guardadas") && <CopyYesterday date={date} meal={meal} label={MEAL_LABELS[meal].toLowerCase()} />}
      {vista === "buscar" ? (
        <FoodSearch date={date} meal={meal} initial={suggestFoods(db)} initialQuery={pickQuery(params.q)} />
      ) : vista === "escanear" ? (
        <BarcodeScanner date={date} meal={meal} />
      ) : vista === "texto" ? (
        <TextEntry date={date} meal={meal} />
      ) : (
        <SavedMealsList date={date} meal={meal} meals={listSavedMealOptions(db)} />
      )}
    </>
  );
}
