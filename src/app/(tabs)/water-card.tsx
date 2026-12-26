"use client";

import { useState } from "react";
import { addWaterAction, undoWaterAction } from "@/server/actions/water";
import { ActionMessage } from "@/ui/components/action-message";
import { formatInt } from "@/ui/format";
import { waterGlasses } from "@/ui/instrument";
import { useActionForm } from "@/ui/use-action-form";
import type { HoyWater } from "@/ui/view-models/hoy";

export function WaterCard({ date, water }: { date: string; water: HoyWater }) {
  const add = useActionForm(addWaterAction);
  const other = useActionForm(addWaterAction);
  const undo = useActionForm(undoWaterAction);
  const [otherOpen, setOtherOpen] = useState(false);
  const [prevSaved, setPrevSaved] = useState(false);
  // Vasos hasta la meta (decorativos: el total va en texto arriba).
  const glasses = water.goalMl !== null ? waterGlasses(water.totalMl, water.goalMl) : null;
  // Al sumar con "Otra" sin error: se cierra el panel (y se vacía el campo, que se desmonta).
  if (other.saved !== prevSaved) {
    setPrevSaved(other.saved);
    if (other.saved) setOtherOpen(false);
  }

  return (
    <section aria-label="Agua" className="tarjeta mb-3.5">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-[17px] font-semibold">Agua</h2>
        <span data-testid="agua-total" className="font-dato text-[13px] text-texto-2">
          {water.goalMl !== null
            ? `${formatInt(water.totalMl)} de ${formatInt(water.goalMl)} ml`
            : `${formatInt(water.totalMl)} ml`}
        </span>
      </div>
      {glasses && (
        <div className="vasos" aria-hidden="true">
          {Array.from({ length: glasses.count }, (_, i) => (
            <span key={i} className={i < glasses.filled ? "vaso vaso-lleno" : "vaso"} />
          ))}
        </div>
      )}

      <form onSubmit={add.onSubmit} className="mt-2.5 flex gap-2">
        <input type="hidden" name="fecha" value={date} />
        <button type="submit" name="ml" value="250" disabled={add.pending} className="boton flex-1 text-[15px]">
          +250 ml
        </button>
        <button type="submit" name="ml" value="500" disabled={add.pending} className="boton flex-1 text-[15px]">
          +500 ml
        </button>
        <button type="button" aria-expanded={otherOpen} onClick={() => setOtherOpen((open) => !open)} className="boton-suave flex-1">
          Otra
        </button>
      </form>

      {otherOpen && (
        <form onSubmit={other.onSubmit} className="mt-2 flex gap-2">
          <input type="hidden" name="fecha" value={date} />
          <label htmlFor="agua-otra" className="sr-only">
            Mililitros
          </label>
          <input id="agua-otra" name="ml" inputMode="numeric" autoComplete="off" placeholder="ml" className="campo flex-1 font-dato" />
          <button type="submit" disabled={other.pending} className="boton">
            Sumar
          </button>
        </form>
      )}

      {water.lastEntryId !== null && (
        <form onSubmit={undo.onSubmit} className="mt-2">
          <input type="hidden" name="id" value={water.lastEntryId} />
          <button disabled={undo.pending} className="min-h-11 text-[15px] text-acento">
            Deshacer
          </button>
        </form>
      )}

      <ActionMessage state={add.state} />
      <ActionMessage state={other.state} />
      <ActionMessage state={undo.state} />
    </section>
  );
}
