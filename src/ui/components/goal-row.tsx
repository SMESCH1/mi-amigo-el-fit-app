import { InstrumentBar } from "@/ui/components/instrument-bar";
import { instrumentReading } from "@/ui/instrument";

/** Un valor contra su meta: el nombre, la lectura en mono ("62 de 144 g") y el instrumento debajo. */
export function GoalRow({ label, value, goal, unit }: { label: string; value: number; goal: number; unit: string }) {
  const reading = instrumentReading(value, goal, unit);
  return (
    <div className="mt-2.5">
      <div className="mb-1 flex justify-between text-[15px]">
        <span>{label}</span>
        <span className="font-dato text-[13px] text-texto-2">
          {reading.overText && <span className="font-semibold text-texto">{reading.overText} · </span>}
          {reading.text}
        </span>
      </div>
      <InstrumentBar value={value} goal={goal} />
    </div>
  );
}
