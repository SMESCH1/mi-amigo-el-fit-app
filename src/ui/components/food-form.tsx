"use client";

import { useId } from "react";
import { createFoodAction, updateFoodAction } from "@/server/actions/foods";
import { ActionMessage } from "@/ui/components/action-message";
import { formatInputNumber } from "@/ui/format";
import { useActionForm } from "@/ui/use-action-form";
import type { OwnFoodView } from "@/ui/view-models/ajustes";

type Initial = Pick<OwnFoodView, "id" | "name" | "brand" | "per100g" | "defaultServingG">;

const MACRO_FIELDS = [
  { name: "kcal", label: "Calorías (kcal)" },
  { name: "proteinG", label: "Proteína (g)" },
  { name: "carbsG", label: "Carbohidratos (g)" },
  { name: "fatG", label: "Grasa (g)" },
] as const;

/** Valores para arrancar un alta (lo que trajo Open Food Facts o la foto de la etiqueta); null donde no hay dato. */
export type FoodPrefill = {
  name: string | null;
  brand: string | null;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  /** La porción que trae la etiqueta (plan 7). */
  defaultServingG?: number | null;
};

const asInput = (n: number | null | undefined) => (n == null ? "" : formatInputNumber(n));

/** El id sale de useId(): Activity deja la ruta escondida en el DOM, y con ids fijos quedarían duplicados. */
function Field({ name, label, defaultValue, numeric = false }: { name: string; label: string; defaultValue: string; numeric?: boolean }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="etiqueta">
        {label}
      </label>
      <input
        id={id}
        name={name}
        defaultValue={defaultValue}
        autoComplete="off"
        inputMode={numeric ? "decimal" : undefined}
        className={`campo mt-1 ${numeric ? "font-dato" : ""}`}
      />
    </div>
  );
}

/** Alta (sin `initial`) o edición de un alimento propio, con los valores de la etiqueta por 100 g. */
export function FoodForm({ initial, prefill, hidden = {} }: { initial?: Initial; prefill?: FoodPrefill | null; hidden?: Record<string, string> }) {
  const { state, pending, saved, onSubmit } = useActionForm(initial ? updateFoodAction : createFoodAction);
  return (
    <form onSubmit={onSubmit} className="tarjeta flex flex-col gap-3">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {initial && <input type="hidden" name="id" value={initial.id} />}
      <Field name="name" label="Nombre" defaultValue={initial?.name ?? prefill?.name ?? ""} />
      <Field name="brand" label="Marca (opcional)" defaultValue={initial?.brand ?? prefill?.brand ?? ""} />
      <fieldset>
        <legend className="etiqueta mb-1">Por 100 g, como en la etiqueta</legend>
        <div className="grid grid-cols-2 gap-3">
          {MACRO_FIELDS.map((f) => (
            <Field
              key={f.name}
              name={f.name}
              label={f.label}
              numeric
              defaultValue={initial ? formatInputNumber(initial.per100g[f.name]) : asInput(prefill?.[f.name])}
            />
          ))}
        </div>
      </fieldset>
      <Field
        name="defaultServingG"
        label="Porción habitual en g (opcional)"
        numeric
        defaultValue={initial ? (initial.defaultServingG != null ? formatInputNumber(initial.defaultServingG) : "") : asInput(prefill?.defaultServingG)}
      />
      <button disabled={pending} className="boton mt-1">
        {initial ? "Guardar cambios" : "Crear alimento"}
      </button>
      {saved && initial && (
        <p role="status" className="text-[15px] text-texto-2">
          Cambios guardados
        </p>
      )}
      <ActionMessage state={state} />
    </form>
  );
}
