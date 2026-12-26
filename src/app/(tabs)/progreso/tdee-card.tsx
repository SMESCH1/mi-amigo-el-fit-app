import Link from "next/link";
import {
  HIGH_COMPLETE_DAYS, HIGH_WINDOW_WEIGH_INS, RECENT_WEIGH_IN_DAYS, type TdeeConfidence,
} from "@/nutrition/adaptive-tdee";
import { formatDecimal, formatInt } from "@/ui/format";
import type { GastoView } from "@/ui/view-models/gasto";
import { MeasuredGoalsAction } from "./measured-goals-action";

type View<S extends GastoView["status"]> = Extract<GastoView, { status: S }>;

const CONFIDENCE_LABELS: Record<TdeeConfidence, string> = { alta: "confianza alta", media: "confianza media" };

function mismatchText(view: View<"no_cierra">): string {
  const tdee = formatInt(view.tdee);
  const bmr = formatInt(view.bmr);
  switch (view.reason) {
    case "pesaje":
      return "Revisá los pesajes: hay uno que no cierra. La tendencia de tu peso cambió más de 4 kg en 4 semanas. No se usa.";
    case "bajo":
      return `Da ${tdee} kcal, menos que tu basal (${bmr}): casi seguro faltan comidas por cargar. No se usa.`;
    case "alto":
      return `Da ${tdee} kcal, más de 2,5 veces tu basal (${bmr}): revisá los pesajes y lo cargado. No se usa.`;
  }
}

const daysText = (n: number) => (n === 1 ? "1 día" : `${n} días`);

/**
 * "Gasto estimado" (plan 11): lo que gastás según tu peso y lo que registraste, al lado de la fórmula. Si difiere en más
 * de 150 kcal, propone ajustar las metas con "Usar este gasto". Nunca las cambia solo.
 */
export function TdeeCard({ view }: { view: GastoView }) {
  return (
    <section aria-labelledby="gasto" className="tarjeta mb-3.5">
      <h2 id="gasto" className="etiqueta">
        Gasto estimado · últimas 4 semanas
      </h2>
      {view.status === "sin_perfil" && (
        <p className="mt-2 text-[15px]">
          Completá tu perfil y tu peso en{" "}
          <Link href="/metas" className="text-acento">
            Metas
          </Link>{" "}
          para estimarlo.
        </p>
      )}
      {view.status === "faltan_datos" && <Missing view={view} />}
      {view.status === "no_cierra" && (
        <p role="note" className="aviso mt-2 text-[15px]">
          {mismatchText(view)}
        </p>
      )}
      {view.status === "ok" && <Estimate view={view} />}
      <p className="mt-3 text-[13px] text-texto-2">
        Sale de lo que registraste y de cómo cambió la tendencia de tu peso (7.700 kcal por kg). Los días sin comidas, o con
        menos del 60 % o más de 2,5 veces lo habitual, no cuentan. Después de un cambio grande en lo que comés, el número
        tarda unas 6 semanas en acomodarse: si cambiaste en las últimas 6 semanas, esperá antes de usarlo.
      </p>
    </section>
  );
}

function Missing({ view }: { view: View<"faltan_datos"> }) {
  const r = view.requirements;
  const upTo = (have: number, need: number) => `${Math.min(have, need)} de ${need}`;
  const rows = [
    { label: "Días desde tu primer pesaje", value: upTo(r.history.have, r.history.need) },
    { label: "Semanas con algún pesaje", value: upTo(r.weeks.have, r.weeks.need) },
    { label: "Pesajes en las últimas 4 semanas", value: upTo(r.weighIns.have, r.weighIns.need) },
    { label: "Días completos en las últimas 4 semanas", value: upTo(r.completeDays.have, r.completeDays.need) },
  ];
  return (
    <>
      <p className="mt-2 text-[17px]">Todavía no hay datos para estimarlo.</p>
      <p data-testid="gasto-faltan" className="mt-1 text-[15px]">
        Si te pesás y cargás todo lo que comés, faltan {view.daysMissing === 1 ? "1 día" : `${view.daysMissing} días`}.
      </p>
      <dl className="mt-2">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-3 py-1 text-[15px]">
            <dt>{row.label}</dt>
            <dd className="shrink-0 font-dato">{row.value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function trendText(changeKg: number): string {
  if (changeKg === 0) return "no cambió";
  return `${changeKg < 0 ? "bajó" : "subió"} ${formatDecimal(Math.abs(changeKg))} kg`;
}

function Estimate({ view }: { view: View<"ok"> }) {
  const difference = view.tdee - view.formulaTdee;
  const { adjust } = view;
  const staleWeighIn = view.daysSinceWeighIn >= RECENT_WEIGH_IN_DAYS;
  const fewData = view.completeDays < HIGH_COMPLETE_DAYS || view.weighIns < HIGH_WINDOW_WEIGH_INS;
  return (
    <>
      <p className="mt-2 mb-1 flex items-baseline gap-2">
        <span data-testid="gasto-estimado" className="font-titulo text-[44px] leading-none tracking-tight">
          {formatInt(view.tdee)}
        </span>
        <span className="text-[17px] text-texto-2">kcal por día</span>
      </p>
      <p className="font-dato text-[13px] text-texto-2">
        Fórmula: {formatInt(view.formulaTdee)} kcal · {CONFIDENCE_LABELS[view.confidence]}
      </p>
      <p className="mt-2 text-[15px]">
        Registraste {formatInt(view.intakeKcal)} kcal por día en {view.completeDays} días completos, y la tendencia de tu peso{" "}
        {trendText(view.trendChangeKg)}.
      </p>
      {view.lowDays > 0 && (
        <p className="mt-1 text-[13px] text-texto-2">
          Dejé afuera {daysText(view.lowDays)} con muy poco cargado: si comiste poco de verdad, tu gasto real es más bajo.
        </p>
      )}
      {view.highDays > 0 && (
        <p className="mt-1 text-[13px] text-texto-2">
          Dejé afuera {daysText(view.highDays)} con mucho más de lo habitual: revisá los gramos que cargaste.
        </p>
      )}
      {view.confidence === "media" && staleWeighIn && (
        <p className="mt-1 text-[13px] text-texto-2">
          Tu último pesaje es de hace {daysText(view.daysSinceWeighIn)}: pesate para afinar el número.
        </p>
      )}
      {view.confidence === "media" && fewData && (
        <p className="mt-1 text-[13px] text-texto-2">Con más días completos y pesajes, el número se afina.</p>
      )}
      {adjust.kind === "cerca" && (
        <p className="mt-3 text-[15px] text-texto-2">Está cerca de la fórmula: tus metas no necesitan cambios por esto.</p>
      )}
      {adjust.kind === "fuera_de_rango" && (
        <p role="note" className="aviso mt-3 text-[15px]">
          Con este gasto, las metas de tu objetivo no entran en los rangos sanos ({adjust.problem}). Armalas con el asistente o a
          mano en Metas.
        </p>
      )}
      {(adjust.kind === "proponer" || adjust.kind === "al_dia") && (
        <MeasuredGoalsAction proposal={adjust.kind === "proponer" ? adjust.goals : null} difference={difference} />
      )}
    </>
  );
}
