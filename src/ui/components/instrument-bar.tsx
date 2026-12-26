import { instrumentScale } from "@/ui/instrument";

/**
 * Pista del instrumento: medición hasta la meta, tramo pasado (en bermellón) y la marca de la meta.
 * Es decorativa (aria-hidden): la lectura va al lado, en texto.
 */
export function InstrumentBar({ value, goal }: { value: number; goal: number }) {
  const scale = instrumentScale(value, goal);
  return (
    <div className="instrumento" aria-hidden="true">
      <div className="instrumento-medida" style={{ width: `${scale.fillPct}%` }} />
      {scale.overPct > 0 && (
        <div className="instrumento-exceso" style={{ left: `${scale.markPct}%`, width: `${scale.overPct}%` }} />
      )}
      <div className="instrumento-marca" style={{ left: `${scale.markPct}%` }} />
    </div>
  );
}
