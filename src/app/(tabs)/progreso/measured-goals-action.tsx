"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { applyMeasuredGoalsAction } from "@/server/actions/gasto";
import { ActionMessage } from "@/ui/components/action-message";
import { formatInt } from "@/ui/format";
import { OBJECTIVE_SHORT_LABELS } from "@/ui/labels";
import { useActionForm } from "@/ui/use-action-form";
import type { MeasuredGoalsView } from "@/ui/view-models/gasto";

/**
 * "Usar este gasto" (plan 11). Con propuesta: las metas que quedarían y el botón. Sin ella, las metas de hoy ya usan el
 * gasto medido. Sigue montado cuando la tarjeta pasa de una cosa a la otra: al guardar, el botón se desmonta y el foco
 * va a la confirmación; al abrir Progreso con las metas al día, no.
 */
export function MeasuredGoalsAction({ proposal, difference }: { proposal: MeasuredGoalsView | null; difference: number }) {
  const apply = useActionForm(applyMeasuredGoalsAction);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const applied = proposal === null;
  const wasApplied = useRef(applied);
  useEffect(() => {
    if (applied && !wasApplied.current) confirmation.current?.focus();
    wasApplied.current = applied;
  }, [applied]);

  if (!proposal) {
    return (
      <p ref={confirmation} tabIndex={-1} data-testid="gasto-al-dia" className="mt-3 text-[15px]">
        Tus metas ya usan este gasto.{" "}
        <Link href="/metas" className="text-acento">
          Ver en Metas
        </Link>
      </p>
    );
  }
  const rows = [
    { label: "Calorías", value: `${formatInt(proposal.kcal)} kcal`, testId: "gasto-propuesta-kcal" },
    { label: "Proteína", value: `${formatInt(proposal.proteinG)} g` },
    { label: "Carbohidratos", value: `${formatInt(proposal.carbsG)} g` },
    { label: "Grasa", value: `${formatInt(proposal.fatG)} g` },
    { label: "Agua", value: `${formatInt(proposal.waterMl)} ml` },
  ];
  return (
    <div className="mt-3 rounded-[10px] border border-linea p-3">
      <p className="text-[15px]">
        Tu gasto da {formatInt(Math.abs(difference))} kcal {difference < 0 ? "menos" : "más"} que la fórmula. Con tu objetivo (
        {OBJECTIVE_SHORT_LABELS[proposal.objective].toLowerCase()}), tus metas quedarían así:
      </p>
      <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-[15px]">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt>{row.label}</dt>
            <dd data-testid={row.testId} className="text-right font-dato">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      <form onSubmit={apply.onSubmit} className="mt-2">
        <input type="hidden" name="kcal" value={proposal.kcal} />
        <button disabled={apply.pending} className="boton w-full">
          Usar este gasto
        </button>
      </form>
      <p className="mt-1.5 text-[13px] text-texto-2">Rigen desde hoy, como al guardarlas en Metas. Nada cambia sin este botón.</p>
      <ActionMessage state={apply.state} />
    </div>
  );
}
