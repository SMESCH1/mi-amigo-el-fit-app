import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { updateEntryGramsAction } from "@/server/actions/diary";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { GramsForm } from "@/ui/components/grams-form";
import { Loading } from "@/ui/components/loading";
import { SheetHeader } from "@/ui/components/sheet-header";
import { formatLongDate } from "@/ui/format";
import { MEAL_LABELS } from "@/ui/labels";
import { cambiarAlimentoHref, hoyHref, pickId } from "@/ui/params";
import { getEntradaView, getLearnedNotice } from "@/ui/view-models/entrada";
import { EntryActions } from "./entry-actions";
import { LearnedAlias } from "./learned-alias";

type Props = PageProps<"/entrada/[id]">;

export default function EntradaPage(props: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <EntradaContent params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

async function EntradaContent({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const entryId = pickId(id);
  const db = getAppDb();
  const entry = entryId === null ? null : getEntradaView(db, entryId);
  if (!entry) notFound();
  const needsReview = entry.status === "sin_revisar";
  // Plan 9, H13: "Cambiar alimento" vuelve acá con ?aprendido=1 cuando aprendió un nombre. Qué nombre sale de la base.
  const learned = query.aprendido === "1" ? getLearnedNotice(db, entry.id) : null;

  return (
    <>
      <SheetHeader title={MEAL_LABELS[entry.meal]} backHref={hoyHref(entry.date)} />
      <h2 className="font-titulo text-[28px] leading-tight">{entry.foodName}</h2>
      <p className="etiqueta">{formatLongDate(entry.date)}</p>
      {learned && <LearnedAlias notice={learned} />}
      {/* Plan 9: de dónde sale el número y, si vino de un texto libre, qué parte del texto. Sirve para decidir qué revisar. */}
      <dl className="mt-3 flex flex-col gap-2 text-[15px]">
        <div>
          <dt className="etiqueta">De dónde sale</dt>
          <dd>{entry.source}</dd>
        </div>
        {entry.fromText && (
          <div>
            <dt className="etiqueta">Lo que escribiste</dt>
            <dd>«{entry.fromText}»</dd>
          </div>
        )}
      </dl>
      {needsReview && <p className="aviso mt-3 text-[15px]">Sin revisar: confirmá los gramos o corregilos.</p>}
      <GramsForm
        action={updateEntryGramsAction}
        per100g={entry.per100g}
        servings={entry.servings}
        defaultGrams={entry.grams}
        submitLabel="Guardar"
        hidden={{ id: String(entry.id) }}
      />
      <Link href={cambiarAlimentoHref(entry.id)} className="boton-suave mt-3 w-full">
        Cambiar alimento
      </Link>
      <EntryActions id={entry.id} needsReview={needsReview} />
    </>
  );
}
