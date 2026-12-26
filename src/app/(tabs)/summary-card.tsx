import type { Macros } from "@/nutrition/macros";
import { DayScale } from "@/ui/components/day-scale";
import { GoalRow } from "@/ui/components/goal-row";
import { formatInt } from "@/ui/format";
import type { Remaining } from "@/ui/remaining";
import type { GoalsDto } from "@/ui/view-models/goals";

/**
 * "Te quedan" con el resaltador, la medición del día sobre la escala de kcal (el lima de la pantalla)
 * y los macros como instrumento.
 */
export function SummaryCard({ goals, totals, remaining }: { goals: GoalsDto; totals: Macros; remaining: Remaining }) {
  return (
    <section aria-label="Resumen del día" className="tarjeta mb-3.5">
      <p className="etiqueta">{remaining.over ? "Te pasaste" : "Te quedan"}</p>
      <p className="mt-2 mb-1 flex items-baseline gap-2">
        <span
          data-testid="te-quedan"
          className={`font-titulo text-[56px] leading-none tracking-tight ${
            remaining.over ? "underline decoration-exceso decoration-4 underline-offset-8" : "resaltador"
          }`}
        >
          {formatInt(remaining.kcal)}
        </span>
        <span className="text-[17px] text-texto-2">{remaining.over ? "kcal de más" : "kcal"}</span>
      </p>
      <DayScale consumed={totals.kcal} goal={goals.kcal} />
      {/* La escala es decorativa: la cuenta queda para el lector de pantalla. */}
      <p className="sr-only">
        Comiste {formatInt(totals.kcal)} de {formatInt(goals.kcal)} kcal
      </p>
      <GoalRow label="Proteína" value={totals.proteinG} goal={goals.proteinG} unit="g" />
      <GoalRow label="Carbohidratos" value={totals.carbsG} goal={goals.carbsG} unit="g" />
      <GoalRow label="Grasa" value={totals.fatG} goal={goals.fatG} unit="g" />
    </section>
  );
}
