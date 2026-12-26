import { FreshOnNavigate } from "@/ui/components/fresh-on-navigate";

/** Hojas de carga y de detalle, a pantalla completa y sin barra de pestañas. Cada visita arranca de cero. */
export default function HojaLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="mx-auto min-h-dvh max-w-[480px] px-4 pb-[calc(24px+env(safe-area-inset-bottom))]">
      <FreshOnNavigate>{children}</FreshOnNavigate>
    </div>
  );
}
