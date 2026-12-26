"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const EVERY_MS = 5000;

/**
 * Mientras haya textos en proceso (decisión 8), o una sugerencia o un resumen semanal que se arman: refresca la pantalla
 * (Hoy o Progreso) cada 5 segundos si está visible, y al volver a primer plano.
 */
export function JobsWatcher() {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(tick, EVERY_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router]);
  return null;
}
