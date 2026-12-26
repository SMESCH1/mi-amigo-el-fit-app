"use client";

import { useId, useState } from "react";
import { macrosForGrams, type Macros } from "@/nutrition/macros";
import { ActionMessage } from "@/ui/components/action-message";
import { formatDecimal, formatInputNumber, formatInt, parseDecimal } from "@/ui/format";
import { useActionForm, type FormAction } from "@/ui/use-action-form";
import type { ServingDto } from "@/ui/view-models/agregar";

type Props = {
  action: FormAction;
  per100g: Macros;
  servings: ServingDto[];
  defaultGrams: number;
  submitLabel: string;
  /** Campos ocultos que la acción necesita además de `grams` (fecha, comida, ids). */
  hidden: Record<string, string>;
};

/** Gramos con chips de porción y los macros calculados en vivo. Lo usan la hoja de carga y el detalle de entrada. */
export function GramsForm({ action, per100g, servings, defaultGrams, submitLabel, hidden }: Props) {
  const inputId = useId();
  const { state, pending, onSubmit } = useActionForm(action);
  const [text, setText] = useState(formatInputNumber(defaultGrams));
  const grams = parseDecimal(text);
  const preview = grams !== null && grams > 0 ? macrosForGrams(per100g, grams) : null;

  return (
    <form onSubmit={onSubmit} className="mt-4">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label htmlFor={inputId} className="etiqueta">
        Gramos
      </label>
      <input
        id={inputId}
        name="grams"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="campo mt-1 font-dato"
      />
      {servings.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {servings.map((s) => (
            <button key={`${s.label}-${s.grams}`} type="button" onClick={() => setText(formatInputNumber(s.grams))} className="boton-suave">
              {s.label} · {formatDecimal(s.grams)} g
            </button>
          ))}
        </div>
      )}
      <dl className="tarjeta mt-4 grid grid-cols-4 gap-2 text-center">
        <div>
          <dt className="etiqueta">kcal</dt>
          <dd className="font-dato text-[17px]" data-testid="preview-kcal">
            {preview ? formatInt(preview.kcal) : "–"}
          </dd>
        </div>
        <div>
          <dt className="etiqueta">Proteína</dt>
          <dd className="font-dato text-[17px]">{preview ? formatDecimal(preview.proteinG) : "–"}</dd>
        </div>
        <div>
          <dt className="etiqueta">Carbos</dt>
          <dd className="font-dato text-[17px]">{preview ? formatDecimal(preview.carbsG) : "–"}</dd>
        </div>
        <div>
          <dt className="etiqueta">Grasa</dt>
          <dd className="font-dato text-[17px]">{preview ? formatDecimal(preview.fatG) : "–"}</dd>
        </div>
      </dl>
      <button disabled={pending || preview === null} className="boton mt-4 w-full">
        {submitLabel}
      </button>
      <ActionMessage state={state} />
    </form>
  );
}
