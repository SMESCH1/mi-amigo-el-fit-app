import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Meal } from "@/db/schema";
import { isRestrictedBarcode, normalizeBarcode } from "@/foods/barcode";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { FoodForm } from "@/ui/components/food-form";
import { Loading } from "@/ui/components/loading";
import { SheetHeader } from "@/ui/components/sheet-header";
import { agregarHref, ALIMENTOS_HREF, nuevoAlimentoHref, pickDateOrNull, pickId, pickMealOrNull } from "@/ui/params";
import { getBarcodePrefill } from "@/ui/view-models/codigo";
import { getLabelView, mergePrefill, type LabelView } from "@/ui/view-models/etiqueta";
import { LabelPhotoButton } from "./label-photo-button";
import { LabelReadingStatus } from "./label-status";
import { LabelWatcher } from "./label-watcher";

type Props = PageProps<"/nuevo-alimento">;

/** De dónde viene el alta: de la URL o, después de la foto, del job (plan 7). */
type Origin = { codigo: string | null; fecha: string | null; comida: Meal | null; sinConexion: boolean };

export default function NuevoAlimentoPage(props: Props) {
  return (
    <Suspense fallback={<Loading />}>
      <NuevoAlimentoContent searchParams={props.searchParams} />
    </Suspense>
  );
}

async function NuevoAlimentoContent({ searchParams }: Pick<Props, "searchParams">) {
  await requireUser();
  const params = await searchParams;
  const db = getAppDb();

  // Después de la foto, la URL trae solo ?etiqueta= (decisión 9): el código, la fecha y la comida salen del job.
  const labelId = pickId(params.etiqueta);
  if (params.etiqueta !== undefined && labelId === null) notFound();
  const label = labelId === null ? null : getLabelView(db, labelId);
  if (labelId !== null && !label) notFound();

  let origin: Origin;
  if (label) {
    origin = { ...label.context, sinConexion: false };
  } else {
    const rawCode = typeof params.codigo === "string" ? params.codigo : undefined;
    const codigo = rawCode === undefined ? null : normalizeBarcode(rawCode);
    if (rawCode !== undefined && codigo === null) notFound();
    origin = { codigo, fecha: pickDateOrNull(params.fecha), comida: pickMealOrNull(params.comida), sinConexion: params.sinConexion === "1" };
  }
  const { codigo } = origin;
  const back = origin.fecha && origin.comida ? { fecha: origin.fecha, comida: origin.comida } : null;
  // Una etiqueta de balanza no pasa por Open Food Facts (resolveBarcode): no hay nada que prellenar.
  const scaleLabel = codigo !== null && isRestrictedBarcode(codigo);
  const offPrefill = codigo && !scaleLabel ? getBarcodePrefill(db, codigo) : null;
  const prefill = label?.status === "done" ? mergePrefill(offPrefill, label.prefill) : offPrefill;

  const hidden: Record<string, string> = {};
  if (codigo) hidden.codigo = codigo;
  if (back) Object.assign(hidden, back);

  const body =
    label?.status === "reading" ? (
      <Reading manualHref={nuevoAlimentoHref({ codigo: codigo ?? undefined, fecha: back?.fecha, comida: back?.comida })} />
    ) : (
      <>
        <Intro label={label} origin={origin} hasOffPrefill={offPrefill !== null} scaleLabel={scaleLabel} />
        <LabelPhotoButton hidden={hidden} />
        {/* La key remonta el formulario cuando cambia la lectura (decisión 9): defaultValue no se actualiza solo, y entre dos URL de esta hoja FreshOnNavigate no remonta. */}
        <FoodForm key={label ? `etiqueta-${label.id}-${label.status}` : "a-mano"} prefill={prefill} hidden={hidden} />
      </>
    );

  return (
    <>
      <SheetHeader title="Nuevo alimento" backHref={back ? agregarHref(back.fecha, back.comida, "escanear") : ALIMENTOS_HREF} />
      {codigo && <p className="etiqueta mb-1">Código {codigo}</p>}
      {/* Con una lectura en la URL, un solo role="status" que sigue montado entre los estados: así VoiceOver anuncia el cambio. */}
      {label ? <LabelReadingStatus status={label.status}>{body}</LabelReadingStatus> : body}
    </>
  );
}

/**
 * Mientras el worker lee la foto. El formulario no se muestra: lo que se escriba se perdería al llegar la lectura.
 * "Leyendo la etiqueta…" y la tarjeta los pone LabelReadingStatus.
 */
function Reading({ manualHref }: { manualHref: string }) {
  return (
    <>
      <LabelWatcher />
      <p className="text-[15px] text-texto-2">Tarda unos segundos. Después revisás los valores antes de crear el alimento.</p>
      <Link href={manualHref} className="inline-flex min-h-11 items-center text-[15px] text-acento">
        Cargar a mano
      </Link>
    </>
  );
}

function Intro({ label, origin, hasOffPrefill, scaleLabel }: { label: LabelView | null; origin: Origin; hasOffPrefill: boolean; scaleLabel: boolean }) {
  if (label?.status === "failed") {
    return (
      <p role="alert" className="aviso mb-3 text-[15px]">
        No se pudo leer la etiqueta. Cargala a mano o probá con otra foto.
      </p>
    );
  }
  // Leída o todavía sin leer: lo dice el role="status" de LabelReadingStatus.
  if (label) return null;
  let intro = "Con los valores de la etiqueta, por 100 g. Después le podés sumar porciones.";
  if (origin.codigo) {
    if (scaleLabel) intro = "Es una etiqueta de balanza (con el peso o el precio adentro): cargalo con la etiqueta, por 100 g.";
    else if (origin.sinConexion) intro = "No se pudo consultar Open Food Facts. Cargalo con la etiqueta, por 100 g.";
    else if (hasOffPrefill) intro = "Open Food Facts lo tiene, pero le faltan datos. Completalos con la etiqueta, por 100 g.";
    else intro = "Open Food Facts no lo tiene. Cargalo con la etiqueta, por 100 g.";
  }
  return <p className="mb-3 text-[15px] text-texto-2">{intro}</p>;
}
