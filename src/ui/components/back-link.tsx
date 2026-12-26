import Link from "next/link";

/** "‹ Ajustes": vuelve a la pantalla de arriba dentro de una pestaña. */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center text-[17px] text-acento">
      ‹ {label}
    </Link>
  );
}
