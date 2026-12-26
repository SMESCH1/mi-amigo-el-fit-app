import Link from "next/link";
import { Suspense } from "react";
import { todayAR } from "@/lib/dates";
import { deleteMeasurementAction, deleteWeightAction } from "@/server/actions/body";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { GoalRow } from "@/ui/components/goal-row";
import { Loading } from "@/ui/components/loading";
import { formatDecimal, formatInt, formatLongDate, formatShortDate, formatSignedDecimal } from "@/ui/format";
import { MEASUREMENT_LABELS, MEASUREMENT_UNITS } from "@/ui/labels";
import { pickRange, progresoHref } from "@/ui/params";
import { getProgresoView, type IntakeAverage, type ProgresoView } from "@/ui/view-models/progreso";
import { weightChart } from "@/ui/weight-chart";
import { JobsWatcher } from "../jobs-watcher";
import { MeasurementForm } from "./measurement-form";
import { TdeeCard } from "./tdee-card";
import { WeeklySummarySection } from "./weekly-summary";
import { WeightChartSvg } from "./weight-chart-svg";
import { WeightForm } from "./weight-form";

type Props = PageProps<"/progreso">;

export default function ProgresoPage(props: Props) {
  return (
    <main>
      <h1 className="mt-1 mb-4 font-titulo text-[34px] leading-tight tracking-tight">Progreso</h1>
      <Suspense fallback={<Loading />}>
        <ProgresoContent searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}

async function ProgresoContent({ searchParams }: Pick<Props, "searchParams">) {
  await requireUser();
  const range = pickRange((await searchParams).rango);
  const db = getAppDb();
  const today = todayAR();
  const view = getProgresoView(db, today, range);
  return (
    <>
      {view.hasOpenJobs && <JobsWatcher />}
      <WeeklySummarySection weekly={view.weekly} failed={view.weeklyFailed} pending={view.weeklyPending} />
      <WeightSection view={view} />
      <WeightHistory weights={view.recentWeights} />
      <MeasurementsSection view={view} />
      <MeasurementHistory measurements={view.recentMeasurements} />
      <IntakeSection intake={view.intake} />
      <TdeeCard view={view.gasto} />
    </>
  );
}

function WeightSection({ view }: { view: ProgresoView }) {
  const { weight, range } = view;
  const chart = weightChart(weight.points, view.fromDate, view.today);
  const first = weight.points[0];
  const last = weight.points[weight.points.length - 1];
  return (
    <section aria-labelledby="peso" className="tarjeta mb-3.5">
      <h2 id="peso" className="etiqueta">
        Peso · media de 7 días
      </h2>
      {weight.avg7 !== null ? (
        <p className="mt-2 mb-1 flex items-baseline gap-2">
          <span data-testid="peso-media" className="resaltador font-titulo text-[44px] leading-none tracking-tight">
            {formatDecimal(weight.avg7)}
          </span>
          <span className="text-[17px] text-texto-2">kg</span>
        </p>
      ) : (
        <p className="mt-2 text-[17px]">{weight.latest ? `Sin registros en los últimos ${range} días.` : "Todavía no cargaste tu peso."}</p>
      )}
      {weight.latest && (
        <p className="font-dato text-[13px] text-texto-2">
          Último: {formatDecimal(weight.latest.kg)} kg, {formatLongDate(weight.latest.date)}
          {weight.change !== null && first && ` · ${formatSignedDecimal(weight.change)} kg desde el ${formatShortDate(first.date)}`}
        </p>
      )}
      {chart && first && last ? (
        <>
          <WeightChartSvg chart={chart} />
          <p className="sr-only">
            Desde el {formatShortDate(first.date)}, la media pasó de {formatDecimal(first.avg7)} a {formatDecimal(last.avg7)} kg.
          </p>
        </>
      ) : (
        weight.points.length === 1 && <p className="mt-2 text-[15px] text-texto-2">Con un registro más aparece el gráfico.</p>
      )}
      <nav aria-label="Rango del gráfico" className="mt-3 grid grid-cols-2 rounded-[10px] bg-linea/60 p-0.5 text-center text-[15px]">
        {([30, 90] as const).map((r) => (
          <Link
            key={r}
            href={progresoHref(r)}
            scroll={false}
            aria-current={range === r ? "page" : undefined}
            className={`inline-flex min-h-11 items-center justify-center rounded-lg ${range === r ? "bg-tarjeta font-semibold" : "text-texto-2"}`}
          >
            {r} días
          </Link>
        ))}
      </nav>
      {/* key: con Activity, la pestaña sigue montada después de medianoche; al cambiar el día, la fecha del
          formulario vuelve a ser hoy. Después de guardar, el formulario se vacía solo. */}
      <WeightForm key={view.today} today={view.today} />
    </section>
  );
}

function WeightHistory({ weights }: { weights: ProgresoView["recentWeights"] }) {
  if (weights.length === 0) return null;
  return (
    <section aria-labelledby="registros-peso" className="mb-3.5">
      <h2 id="registros-peso" className="etiqueta mx-4 mb-1.5">
        Registros de peso
      </h2>
      <ul className="lista">
        {weights.map((w) => (
          <li key={w.date} className="fila">
            <span>
              <span className="block font-dato text-[17px]">{formatDecimal(w.kg)} kg</span>
              <span className="block text-[13px] text-texto-2">{formatLongDate(w.date)}</span>
            </span>
            <ConfirmDelete action={deleteWeightAction} hidden={{ fecha: w.date }} label={`Borrar el peso del ${formatLongDate(w.date)}`} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function MeasurementsSection({ view }: { view: ProgresoView }) {
  return (
    <section aria-labelledby="medidas" className="tarjeta mb-3.5">
      <h2 id="medidas" className="etiqueta">
        Medidas
      </h2>
      {view.measurements.length === 0 ? (
        <p className="mt-2 text-[15px] text-texto-2">Todavía no cargaste medidas.</p>
      ) : (
        <dl className="mt-1">
          {view.measurements.map((m) => (
            <div key={m.type} className="flex items-baseline justify-between gap-3 py-1.5">
              <dt className="text-[17px]">{MEASUREMENT_LABELS[m.type]}</dt>
              <dd className="text-right">
                <span className="font-dato text-[17px]">
                  {formatDecimal(m.latest.value)} {MEASUREMENT_UNITS[m.type]}
                </span>
                <span className="block font-dato text-[12px] text-texto-2">
                  {formatShortDate(m.latest.date)}
                  {m.change !== null && m.since && ` · ${formatSignedDecimal(m.change)} ${MEASUREMENT_UNITS[m.type]} desde el ${formatShortDate(m.since)}`}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      <MeasurementForm key={view.today} today={view.today} />
    </section>
  );
}

function MeasurementHistory({ measurements }: { measurements: ProgresoView["recentMeasurements"] }) {
  if (measurements.length === 0) return null;
  return (
    <section aria-labelledby="registros-medidas" className="mb-3.5">
      <h2 id="registros-medidas" className="etiqueta mx-4 mb-1.5">
        Registros de medidas
      </h2>
      <ul className="lista">
        {measurements.map((m) => {
          const label = MEASUREMENT_LABELS[m.type];
          return (
            <li key={m.id} className="fila">
              <span>
                <span className="block text-[17px]">
                  {label} <span className="font-dato">{formatDecimal(m.value)} {MEASUREMENT_UNITS[m.type]}</span>
                </span>
                <span className="block text-[13px] text-texto-2">{formatLongDate(m.date)}</span>
              </span>
              <ConfirmDelete
                action={deleteMeasurementAction}
                hidden={{ id: String(m.id) }}
                label={`Borrar ${label.toLowerCase()} del ${formatLongDate(m.date)}`}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function IntakeSection({ intake }: { intake: ProgresoView["intake"] }) {
  return (
    <section aria-labelledby="ultimos-dias" className="tarjeta mb-3.5">
      <h2 id="ultimos-dias" className="etiqueta">
        Últimos 7 días, promedio
      </h2>
      {intake === null ? (
        <p className="mt-2 text-[15px] text-texto-2">No hay comidas cargadas en los últimos 7 días.</p>
      ) : (
        <>
          <IntakeRow label="Calorías" average={intake.kcal} unit="kcal" />
          <IntakeRow label="Proteína" average={intake.proteinG} unit="g" />
          <p className="mt-3 text-[13px] text-texto-2">
            {intake.days === 1 ? "Un día con comidas cargadas" : `${intake.days} días con comidas cargadas`}, sin contar hoy.
          </p>
        </>
      )}
    </section>
  );
}

function IntakeRow({ label, average, unit }: { label: string; average: IntakeAverage; unit: string }) {
  if (average.goal === null) {
    return (
      <div className="mt-2.5 flex justify-between text-[15px]">
        <span>{label}</span>
        <span className="font-dato text-[13px] text-texto-2">
          {formatInt(average.value)} {unit}
        </span>
      </div>
    );
  }
  return <GoalRow label={label} value={average.value} goal={average.goal} unit={unit} />;
}
