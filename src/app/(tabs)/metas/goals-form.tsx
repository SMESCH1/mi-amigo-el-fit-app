"use client";

import { useState } from "react";
import type { GoalBreakdown } from "@/nutrition/goals";
import { saveGoalsAction } from "@/server/actions/metas";
import { ActionMessage } from "@/ui/components/action-message";
import { formatInt, parseDecimal } from "@/ui/format";
import { useActionForm } from "@/ui/use-action-form";
import type { GoalsDto } from "@/ui/view-models/goals";

const FIELDS = [
  { name: "kcal", label: "Calorías (kcal)" },
  { name: "proteinG", label: "Proteína (g)" },
  { name: "carbsG", label: "Carbohidratos (g)" },
  { name: "fatG", label: "Grasa (g)" },
  { name: "waterMl", label: "Agua (ml)" },
] as const;

type Values = Record<(typeof FIELDS)[number]["name"], string>;

function toValues(goals: GoalsDto | GoalBreakdown | null): Values {
  return {
    kcal: goals ? String(goals.kcal) : "",
    proteinG: goals ? String(goals.proteinG) : "",
    carbsG: goals ? String(goals.carbsG) : "",
    fatG: goals ? String(goals.fatG) : "",
    waterMl: goals ? String(goals.waterMl) : "",
  };
}

/** Arranca con las metas vigentes o, si no hay, con las sugeridas. Cualquier valor se puede pisar. */
export function GoalsForm({ current, suggestion }: { current: GoalsDto | null; suggestion: GoalBreakdown | null }) {
  const { state, pending, saved, onSubmit } = useActionForm(saveGoalsAction);
  const [values, setValues] = useState<Values>(() => toValues(current ?? suggestion));
  // Las metas vigentes también cambian desde el asistente (plan 8). Con Activity, esta pestaña sigue montada y el
  // formulario conservaría los valores de antes: cuando cambian las vigentes, las toma. Al guardar acá, las vigentes
  // pasan a ser lo que se escribió, así que no se nota ni se pierde el "Metas guardadas".
  const currentKey = JSON.stringify(current);
  const [seenCurrent, setSeenCurrent] = useState(currentKey);
  if (seenCurrent !== currentKey) {
    setSeenCurrent(currentKey);
    setValues(toValues(current ?? suggestion));
  }
  const typedKcal = parseDecimal(values.kcal);
  const belowBmr = suggestion !== null && typedKcal !== null && typedKcal < suggestion.bmr;

  return (
    <form onSubmit={onSubmit} aria-labelledby="tus-metas" className="tarjeta mt-6 flex flex-col gap-3">
      <h2 id="tus-metas" className="text-[17px] font-semibold">
        Tus metas
      </h2>
      <p className="-mt-2 text-[15px] text-texto-2">Rigen desde hoy. Los días anteriores conservan las suyas.</p>
      {FIELDS.map((field) => (
        <div key={field.name} className="flex flex-col gap-1">
          <label htmlFor={field.name} className="etiqueta">
            {field.label}
          </label>
          <input
            id={field.name}
            name={field.name}
            inputMode="numeric"
            autoComplete="off"
            value={values[field.name]}
            onChange={(e) => setValues((v) => ({ ...v, [field.name]: e.target.value }))}
            className="campo font-dato"
          />
        </div>
      ))}
      {suggestion && (
        <button type="button" onClick={() => setValues(toValues(suggestion))} className="boton-suave">
          Usar las sugeridas
        </button>
      )}
      {belowBmr && suggestion && (
        <p role="note" className="aviso text-[15px]">
          Esta meta queda debajo de tu metabolismo basal ({formatInt(suggestion.bmr)} kcal). Podés guardarla igual.
        </p>
      )}
      <button disabled={pending} className="boton">
        Guardar metas
      </button>
      {saved && (
        <p role="status" className="text-[15px] text-texto-2">
          Metas guardadas
        </p>
      )}
      <ActionMessage state={state} />
    </form>
  );
}
