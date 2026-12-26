import { TabBar } from "@/ui/components/tab-bar";

/** Pantallas con la barra de pestañas: Hoy, Progreso, Ajustes y Metas. */
export default function TabsLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <div className="mx-auto max-w-[480px] px-4 pb-[calc(96px+env(safe-area-inset-bottom))]">{children}</div>
      <TabBar />
    </>
  );
}
