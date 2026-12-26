import Link from "next/link";
import { addDays } from "@/lib/dates";
import { formatLongDate } from "@/ui/format";
import { hoyHref } from "@/ui/params";

export function DateNav({ date }: { date: string }) {
  return (
    <nav aria-label="Cambiar de día" className="mb-3.5 flex items-center justify-between text-[15px] text-texto-2">
      <Link href={hoyHref(addDays(date, -1))} aria-label="Día anterior" className="inline-flex min-h-11 min-w-11 items-center justify-center text-[22px] leading-none text-acento">
        ‹
      </Link>
      <span data-testid="fecha">{formatLongDate(date)}</span>
      <Link href={hoyHref(addDays(date, 1))} aria-label="Día siguiente" className="inline-flex min-h-11 min-w-11 items-center justify-center text-[22px] leading-none text-acento">
        ›
      </Link>
    </nav>
  );
}
