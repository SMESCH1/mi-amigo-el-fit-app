import type { Objective } from "@/db/schema";
import {
  FAT_KCAL_SHARE,
  FAT_MIN_G_PER_KG,
  OBJECTIVE_ADJUSTMENTS,
  PROTEIN_G_PER_KG,
  WATER_ML_PER_KG,
  type GoalBreakdown,
} from "@/nutrition/goals";
import { formatDecimal, formatInt } from "@/ui/format";

/** "Gasto − 20 %", "Gasto + 10 %" o "Igual al gasto". */
function adjustmentDetail(objective: Objective): string {
  const adjustment = OBJECTIVE_ADJUSTMENTS[objective];
  if (adjustment === 0) return "Igual al gasto";
  return `Gasto ${adjustment < 0 ? "−" : "+"} ${formatDecimal(Math.abs(adjustment) * 100)} %`;
}

function Step({ label, detail, value }: { label: string; detail: string; value: string }) {
  return (
    <li className="fila">
      <div>
        <div className="text-[17px]">{label}</div>
        <div className="font-dato text-[12px] text-texto-2">{detail}</div>
      </div>
      <span className="shrink-0 font-dato text-[15px]">{value}</span>
    </li>
  );
}

/** La calculadora paso a paso (spec, sección 7), con los avisos en texto y marca bermellón. */
export function Breakdown({ suggestion, objective }: { suggestion: GoalBreakdown; objective: Objective }) {
  return (
    <section aria-labelledby="sugeridas" className="mt-6">
      <h2 id="sugeridas" className="mx-4 mb-1.5 font-dato text-xs text-texto-2">
        Metas sugeridas
      </h2>
      <ol className="lista">
        <Step label="Metabolismo basal" detail="Mifflin-St Jeor" value={`${formatInt(suggestion.bmr)} kcal`} />
        <Step label="Gasto diario" detail="Basal × actividad" value={`${formatInt(suggestion.tdee)} kcal`} />
        <Step label="Calorías" detail={adjustmentDetail(objective)} value={`${formatInt(suggestion.kcal)} kcal`} />
        <Step label="Proteína" detail={`${formatDecimal(PROTEIN_G_PER_KG)} g por kg`} value={`${formatInt(suggestion.proteinG)} g`} />
        <Step label="Grasa" detail={`${formatDecimal(FAT_KCAL_SHARE * 100)} % de las kcal, mínimo ${formatDecimal(FAT_MIN_G_PER_KG)} g por kg`} value={`${formatInt(suggestion.fatG)} g`} />
        <Step label="Carbohidratos" detail="Lo que queda, ÷ 4" value={`${formatInt(suggestion.carbsG)} g`} />
        <Step label="Agua" detail={`${formatDecimal(WATER_ML_PER_KG)} ml por kg`} value={`${formatInt(suggestion.waterMl)} ml`} />
      </ol>
      {suggestion.belowBmr && (
        <p role="note" className="aviso mt-3 text-[15px]">
          La meta de calorías queda por debajo de tu metabolismo basal.
        </p>
      )}
      {suggestion.macrosExceedKcal && (
        <p role="note" className="aviso mt-3 text-[15px]">
          La proteína y la grasa mínima ya superan las calorías de la meta: los carbohidratos quedan en 0.
        </p>
      )}
    </section>
  );
}
