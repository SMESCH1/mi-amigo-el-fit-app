"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

type Tab = { href: string; label: string; icon: "hoy" | "progreso" | "ajustes"; isActive: (path: string) => boolean };

const TABS: Tab[] = [
  { href: "/", label: "Hoy", icon: "hoy", isActive: (p) => p === "/" },
  { href: "/progreso", label: "Progreso", icon: "progreso", isActive: (p) => p.startsWith("/progreso") },
  { href: "/ajustes", label: "Ajustes", icon: "ajustes", isActive: (p) => p.startsWith("/ajustes") || p.startsWith("/metas") },
];

function TabIcon({ icon }: { icon: Tab["icon"] }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[26px] fill-none stroke-current" strokeWidth={1.8}>
      {icon === "hoy" && (
        <>
          <rect x="4" y="5" width="16" height="15" rx="2" />
          <path d="M4 9h16M9 3v4M15 3v4" />
        </>
      )}
      {icon === "progreso" && <path d="M4 19h16M5 15l4-4 4 3 6-7" />}
      {icon === "ajustes" && (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
        </>
      )}
    </svg>
  );
}

/**
 * Con Cache Components, usePathname suspende en las rutas con un parámetro que no se conoce en el build
 * (/ajustes/alimentos/[id]) y, sin un Suspense, el build falla. El fallback es la misma barra sin pestaña
 * activa; la activa llega con el resto de la página.
 */
export function TabBar() {
  return (
    <Suspense fallback={<Tabs pathname={null} />}>
      <CurrentTabs />
    </Suspense>
  );
}

function CurrentTabs() {
  return <Tabs pathname={usePathname()} />;
}

function Tabs({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Secciones"
      className="fixed inset-x-0 bottom-0 flex justify-around border-t border-linea bg-tarjeta/95 pt-2 pb-[max(8px,env(safe-area-inset-bottom))] backdrop-blur-xl"
    >
      {TABS.map((tab) => {
        const active = pathname !== null && tab.isActive(pathname);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-[44px] w-20 flex-col items-center gap-0.5 text-[10px] ${active ? "text-acento" : "text-texto-2"}`}
          >
            <TabIcon icon={tab.icon} />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
