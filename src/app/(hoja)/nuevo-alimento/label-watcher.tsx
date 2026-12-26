"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Más seguido que JobsWatcher de Hoy (5 s): acá el usuario está mirando la pantalla, esperando la lectura. */
const EVERY_MS = 2000;

/**
 * Mientras se lee la etiqueta (plan 7, decisión 9): refresca el alta cada 2 segundos si la pantalla está visible, y al
 * volver a primer plano. Con Activity, una hoja escondida limpia sus efectos y no refresca.
 */
export function LabelWatcher() {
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
