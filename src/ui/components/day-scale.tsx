import { Fragment } from "react";
import { formatInt } from "@/ui/format";
import { dayScale, type ScaleAlign } from "@/ui/instrument";

const ALIGN_CLASS: Record<ScaleAlign, string> = {
  start: "",
  center: "alinear-centro",
  end: "alinear-fin",
};

/**
 * La medición del día sobre la escala de kcal: lo comido como punto (con halo lima en claro, lima en
 * oscuro), la meta como marca y una guía punteada hasta la lectura. Es decorativa (aria-hidden): la
 * misma información va en texto en la tarjeta.
 */
export function DayScale({ consumed, goal }: { consumed: number; goal: number }) {
  const s = dayScale(consumed, goal);
  return (
    <div className="escala" aria-hidden="true">
      <div className="escala-eje" />
      {/* Las marcas van antes que la medición: si lo comido las pasa, quedan debajo. */}
      {s.ticks.map((tick) => (
        <Fragment key={tick.kcal}>
          <span className="escala-marca" style={{ left: `${tick.pct}%` }} />
          <span className={`escala-rotulo ${tick.kcal === 0 ? "" : ALIGN_CLASS.center}`} style={{ left: `${tick.pct}%` }}>
            {formatInt(tick.kcal)}
          </span>
        </Fragment>
      ))}
      <div className="escala-medida" style={{ left: 0, width: `${s.fillPct}%` }} />
      {s.overPct > 0 && <div className="escala-exceso" style={{ left: `${s.goalPct}%`, width: `${s.overPct}%` }} />}
      <span className="escala-meta" style={{ left: `${s.goalPct}%` }} />
      <span className={`escala-rotulo ${ALIGN_CLASS[s.goalAlign]}`} style={{ left: `${s.goalPct}%` }}>
        meta {formatInt(goal)}
      </span>
      <span className="escala-guia" style={{ left: `${s.consumedPct}%` }} />
      <span className="escala-punto" style={{ left: `${s.consumedPct}%` }} />
      <span className={`escala-lectura ${ALIGN_CLASS[s.readingAlign]}`} style={{ left: `${s.consumedPct}%` }}>
        {formatInt(consumed)} kcal
      </span>
    </div>
  );
}
