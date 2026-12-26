import { formatDecimal, formatInt } from "@/ui/format";
import { BMI_CATEGORY_LABELS } from "@/ui/labels";
import type { GoalsChatNumbersView } from "@/ui/view-models/asistente-metas";

function Row({ label, detail, value, testId }: { label: string; detail: string; value: string; testId?: string }) {
  return (
    <li className="fila">
      <div>
        <div className="text-[17px]">{label}</div>
        <div className="font-dato text-[12px] text-texto-2">{detail}</div>
      </div>
      <span data-testid={testId} className="shrink-0 font-dato text-[15px]">
        {value}
      </span>
    </li>
  );
}

/** Los números del código (plan 8): los calcula la app antes de la charla, y Claude los recibe como datos. */
export function NumbersCard({ numbers }: { numbers: GoalsChatNumbersView }) {
  return (
    <section aria-labelledby="tus-numeros" className="mb-4">
      <h2 id="tus-numeros" className="mx-4 mb-1.5 font-dato text-xs text-texto-2">
        Tus números
      </h2>
      <ul className="lista">
        <Row label="IMC" detail={`${BMI_CATEGORY_LABELS[numbers.bmiCategory]} · categorías de la OMS`} value={formatDecimal(numbers.bmi)} testId="imc" />
        <Row label="Metabolismo basal" detail="Mifflin-St Jeor" value={`${formatInt(numbers.bmr)} kcal`} />
        <Row
          label="Gasto diario"
          detail={
            numbers.measured
              ? `Con tu registro de ${numbers.measured.windowDays} días · fórmula ${formatInt(numbers.formulaTdee)} kcal`
              : "Basal × actividad"
          }
          value={`${formatInt(numbers.tdee)} kcal`}
          testId="gasto-diario"
        />
        <Row label="Peso" detail="Último registro" value={`${formatDecimal(numbers.weightKg)} kg`} />
        <Row label="Edad y altura" detail="De tu perfil" value={`${numbers.ageYears} años · ${formatDecimal(numbers.heightCm)} cm`} />
      </ul>
      <p className="mx-4 mt-1.5 text-[13px] text-texto-2">
        Los calcula la app. Claude los recibe, con tu edad, sexo, altura, peso y actividad, solo en esta pantalla.
      </p>
      {numbers.lowBmi && (
        <p role="note" className="aviso mt-3 text-[15px]">
          Con un IMC menor a 18,5, consultá con un profesional de la salud antes de cambiar tus metas.
        </p>
      )}
    </section>
  );
}
