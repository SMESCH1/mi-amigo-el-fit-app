import Link from "next/link";
import type { Macros } from "@/nutrition/macros";
import { formatInt } from "@/ui/format";

/**
 * Antes de la primera meta, el número grande es lo que llevás, con el resaltador: la firma se ve
 * también en el estado vacío. Debajo, la invitación a definir metas.
 */
export function NoGoalsCard({ totals }: { totals: Macros }) {
  return (
    <section aria-label="Resumen del día" className="tarjeta mb-3.5">
      <p className="etiqueta">Llevás</p>
      <p className="mt-2 mb-2 flex items-baseline gap-2">
        <span className="resaltador font-titulo text-[56px] leading-none tracking-tight">{formatInt(totals.kcal)}</span>
        <span className="text-[17px] text-texto-2">kcal</span>
      </p>
      <p className="font-dato text-xs text-texto-2">
        P {formatInt(totals.proteinG)} g · C {formatInt(totals.carbsG)} g · G {formatInt(totals.fatG)} g
      </p>
      <p className="mt-1.5 text-[15px] text-texto-2">Con tus metas, esto pasa a ser cuánto te queda.</p>
      <Link href="/metas" className="boton mt-2.5 w-full text-[15px]">
        Definí tus metas
      </Link>
    </section>
  );
}
