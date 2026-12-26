"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Refresca la pantalla cada `everyMs` si está visible, y al volver a primer plano. Con Activity, una ruta escondida
 * limpia sus efectos y no refresca. Es lo mismo que JobsWatcher (Hoy) y LabelWatcher (la etiqueta), con el intervalo
 * como prop; lo usa el asistente de metas (plan 8).
 */
export function AutoRefresh({ everyMs }: { everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, everyMs]);
  return null;
}
