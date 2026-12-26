import { formatDecimal, formatShortDate } from "@/ui/format";
import type { WeightChart } from "@/ui/weight-chart";

/**
 * Registros como puntos grises, la media de 7 días como línea de tinta y la última media con la medición
 * lima. Decorativo (aria-hidden): la página pone la lectura en texto.
 */
export function WeightChartSvg({ chart }: { chart: WeightChart }) {
  return (
    <svg viewBox={`0 0 ${chart.width} ${chart.height}`} aria-hidden="true" data-testid="grafico-peso" className="mt-3 block w-full">
      {chart.yTicks.map((tick) => (
        <g key={tick.kg}>
          <line x1={chart.plotLeft} x2={chart.plotRight} y1={tick.y} y2={tick.y} className="grafico-guia" />
          <text x={chart.plotLeft - 4} y={tick.y + 3.5} textAnchor="end" className="grafico-rotulo">
            {formatDecimal(tick.kg)}
          </text>
        </g>
      ))}
      {chart.xLabels.map((label, i) => (
        <text key={label.date} x={label.x} y={chart.height - 6} textAnchor={i === 0 ? "start" : "end"} className="grafico-rotulo">
          {formatShortDate(label.date)}
        </text>
      ))}
      {chart.dots.map((dot, i) => (
        <circle key={i} cx={dot.x} cy={dot.y} r={2.5} className="grafico-registro" />
      ))}
      <path d={chart.avgPath} className="grafico-media" />
      <circle cx={chart.last.x} cy={chart.last.y} r={7} className="grafico-halo" />
      <circle cx={chart.last.x} cy={chart.last.y} r={3.5} className="grafico-punto" />
    </svg>
  );
}
