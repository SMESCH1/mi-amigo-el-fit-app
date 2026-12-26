import Link from "next/link";

/** Encabezado de hoja de iOS: "Cancelar" a la izquierda y el título al centro. */
export function SheetHeader({ title, backHref, backLabel = "Cancelar" }: { title: string; backHref: string; backLabel?: string }) {
  return (
    <header className="mb-4 grid grid-cols-[1fr_auto_1fr] items-center pt-3">
      <Link href={backHref} className="inline-flex min-h-11 items-center justify-self-start text-[17px] text-acento">
        {backLabel}
      </Link>
      <h1 className="text-[17px] font-semibold">{title}</h1>
      <span />
    </header>
  );
}
