import Link from "next/link";
import { formatDecimal, formatInt } from "@/ui/format";
import { MEAL_LABELS } from "@/ui/labels";
import { agregarHref, guardarComidaHref } from "@/ui/params";
import type { HoyMeal } from "@/ui/view-models/hoy";
import { JobRow } from "./job-row";

/**
 * Una comida dentro de la lista agrupada de Hoy: la cabecera (nombre, kcal y el "+" para agregar)
 * y debajo, con sangría, lo que se cargó.
 */
export function MealSection({ date, meal }: { date: string; meal: HoyMeal }) {
  const headingId = `comida-${meal.meal}`;
  const label = MEAL_LABELS[meal.meal];
  const empty = meal.entries.length === 0;
  return (
    <section aria-labelledby={headingId} data-testid={headingId} className="comida">
      <div className="fila">
        <h3 id={headingId} tabIndex={-1} className="text-[17px] font-semibold">
          {label}
        </h3>
        <div className="flex items-center gap-1">
          <span className="font-dato text-sm text-texto-2">
            {empty ? (
              <>
                <span aria-hidden="true">—</span>
                <span className="sr-only">sin nada cargado</span>
              </>
            ) : (
              <>
                {formatInt(meal.kcal)}
                <span className="sr-only"> kcal</span>
              </>
            )}
          </span>
          <Link href={agregarHref(date, meal.meal)} aria-label={`Agregar a ${label.toLowerCase()}`} className="boton-mas">
            <span aria-hidden="true">+</span>
          </Link>
        </div>
      </div>
      {meal.entries.map((entry) => (
        <Link key={entry.id} href={`/entrada/${entry.id}`} className="fila pl-7">
          <div>
            <div className="text-base">{entry.name}</div>
            <div className="font-dato text-xs text-texto-2">
              {formatDecimal(entry.grams)} g
              {entry.status === "sin_revisar" && (
                <span className="ml-2 rounded border border-linea px-1.5 text-[11px] text-texto">sin revisar</span>
              )}
            </div>
          </div>
          <span className="font-dato text-sm text-texto-2">
            {formatInt(entry.kcal)}
            <span className="sr-only"> kcal</span>
          </span>
        </Link>
      ))}
      {meal.jobs.map((job) => (
        <JobRow key={job.id} date={date} meal={meal.meal} job={job} />
      ))}
      {!empty && (
        <div className="fila py-0 pl-7">
          <Link href={guardarComidaHref(date, meal.meal)} className="inline-flex min-h-11 items-center text-[15px] text-acento">
            Guardar como comida
          </Link>
        </div>
      )}
    </section>
  );
}
