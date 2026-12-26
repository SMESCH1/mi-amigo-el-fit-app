"use client";

import type { Meal } from "@/db/schema";
import { applySavedMealAction } from "@/server/actions/saved-meals";
import { ActionMessage } from "@/ui/components/action-message";
import { formatDecimal } from "@/ui/format";
import { useActionForm } from "@/ui/use-action-form";
import type { SavedMealOption } from "@/ui/view-models/agregar";

export function SavedMealsList({ date, meal, meals }: { date: string; meal: Meal; meals: SavedMealOption[] }) {
  const { state, pending, onSubmit } = useActionForm(applySavedMealAction);
  if (meals.length === 0) {
    return <p className="text-[15px] text-texto-2">Todavía no guardaste comidas. Se guardan desde Hoy, con “Guardar como comida”.</p>;
  }
  return (
    <>
      <ul className="lista">
        {meals.map((saved) => (
          <li key={saved.id} className="fila">
            <div>
              <div className="text-[17px]">{saved.name}</div>
              <div className="font-dato text-[12px] text-texto-2">
                {saved.items.map((item) => `${item.name} ${formatDecimal(item.grams)} g`).join(" · ")}
              </div>
            </div>
            <form onSubmit={onSubmit}>
              <input type="hidden" name="fecha" value={date} />
              <input type="hidden" name="comida" value={meal} />
              <input type="hidden" name="savedMealId" value={saved.id} />
              <button disabled={pending} aria-label={`Agregar ${saved.name}`} className="boton-suave">
                Agregar
              </button>
            </form>
          </li>
        ))}
      </ul>
      <ActionMessage state={state} />
    </>
  );
}
