import { GoalRow } from "@/ui/components/goal-row";
import { formatDecimal, formatInt, formatLongDate, formatSignedDecimal } from "@/ui/format";
import type { ProgresoView } from "@/ui/view-models/progreso";
import { WeeklyRetry } from "./weekly-retry";

type Weekly = NonNullable<ProgresoView["weekly"]>;

/**
 * "Tu semana" (plan 6): los números son del código y el texto, de Claude. Sin resumen todavía, no se muestra. Mientras
 * se arma uno (por ejemplo, después de "Reintentar"), lo dice; Progreso se refresca sola con JobsWatcher.
 */
export function WeeklySummarySection({
  weekly, failed, pending,
}: { weekly: ProgresoView["weekly"]; failed: ProgresoView["weeklyFailed"]; pending: ProgresoView["weeklyPending"] }) {
  if (!weekly && !failed && !pending) return null;
  return (
    <section aria-labelledby="tu-semana" className="tarjeta mb-3.5">
      <h2 id="tu-semana" className="etiqueta">
        Tu semana
      </h2>
      {/* Siempre montado: al tocar "Reintentar", el lector de pantalla anuncia el cambio. */}
      <p role="status" className={pending ? "mt-2 text-[15px] text-texto-2" : "sr-only"}>
        {pending && `Armando el resumen de la semana del ${formatLongDate(pending.weekStart)}…`}
      </p>
      {failed && (
        <div className="mt-2">
          <p className="aviso text-[15px]">No se pudo armar el resumen de la semana del {formatLongDate(failed.weekStart)}.</p>
          <WeeklyRetry jobId={failed.jobId} />
        </div>
      )}
      {weekly && <WeeklyBody weekly={weekly} />}
    </section>
  );
}

function WeeklyBody({ weekly }: { weekly: Weekly }) {
  const s = weekly.stats;
  return (
    <>
      <p className="mt-1 text-[15px]">
        Semana del {formatLongDate(s.weekStart)} al {formatLongDate(s.weekEnd)}
      </p>
      {s.daysLogged === 0 ? (
        <p className="mt-2 text-[15px] text-texto-2">Esa semana no registraste comidas.</p>
      ) : (
        <>
          <p className="mt-2 font-dato text-[13px] text-texto-2">{s.daysLogged} de 7 días con comidas registradas</p>
          {s.kcal && <Average label="Calorías por día" value={s.kcal.avg} goal={s.kcal.goal} unit="kcal" />}
          {s.daysOverGoal !== null && (
            <p className="mt-2 text-[15px]">{s.daysOverGoal === 1 ? "1 día por encima de la meta" : `${s.daysOverGoal} días por encima de la meta`}</p>
          )}
          {s.proteinG && <Average label="Proteína por día" value={s.proteinG.avg} goal={s.proteinG.goal} unit="g" />}
          {s.waterMl && <Average label="Agua por día" value={s.waterMl.avg} goal={s.waterMl.goal} unit="ml" />}
          {s.weight && (
            <p className="mt-2.5 text-[15px]">
              Peso, media de 7 días:{" "}
              <span className="font-dato">
                de {formatDecimal(s.weight.first)} a {formatDecimal(s.weight.last)} kg ({formatSignedDecimal(s.weight.change)})
              </span>
            </p>
          )}
          {s.unreviewed > 0 && (
            <p className="mt-2 text-[15px]">{s.unreviewed === 1 ? "1 entrada sin revisar" : `${formatInt(s.unreviewed)} entradas sin revisar`}</p>
          )}
        </>
      )}
      {weekly.text && <p className="mt-3 text-[15px] leading-relaxed">{weekly.text}</p>}
    </>
  );
}

function Average({ label, value, goal, unit }: { label: string; value: number; goal: number | null; unit: string }) {
  if (goal === null) {
    return (
      <div className="mt-2.5 flex justify-between text-[15px]">
        <span>{label}</span>
        <span className="font-dato text-[13px] text-texto-2">
          {formatInt(value)} {unit}
        </span>
      </div>
    );
  }
  return <GoalRow label={label} value={value} goal={goal} unit={unit} />;
}
