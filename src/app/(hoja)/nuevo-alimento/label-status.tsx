"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { LabelStatus } from "@/ui/view-models/etiqueta";

/** Lo que anuncia el estado. "No se pudo leer" no va acá: lo dice un role="alert" de la página. */
const TEXT: Record<LabelStatus, string> = {
  reading: "Leyendo la etiqueta…",
  done: "Listo: revisá los valores, por 100 g, y tocá Crear alimento.",
  waiting: "Todavía no se pudo leer la etiqueta. Cargala a mano o probá más tarde.",
  failed: "",
};

const TEXT_CLASS: Record<LabelStatus, string> = {
  reading: "text-[17px] font-semibold",
  done: "mb-3 text-[15px]",
  waiting: "aviso mb-3 text-[15px]",
  failed: "sr-only",
};

/**
 * La lectura de la foto de la etiqueta (plan 7), para VoiceOver:
 * - un solo `role="status"`, montado mientras la URL tenga ?etiqueta=, que cambia de texto con el estado. Uno que nace
 *   ya con el texto no se anuncia;
 * - al pasar a done, el foco va a "Nombre", el primer campo del formulario precargado. Si la hoja abre ya leída
 *   (recargar, el atrás), no lo mueve.
 *
 * Mientras se lee, el contenedor es la tarjeta de "Leyendo la etiqueta…": el texto queda en el mismo `<p>` en todos
 * los estados.
 */
export function LabelReadingStatus({ status, children }: { status: LabelStatus; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(status);
  useEffect(() => {
    // Después del commit: el formulario ya se remontó con su key nueva (etiqueta-<id>-done).
    if (status === "done" && previous.current !== "done") {
      ref.current?.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
    }
    previous.current = status;
  }, [status]);
  return (
    <div ref={ref} className={status === "reading" ? "tarjeta flex flex-col gap-1" : undefined}>
      <p role="status" className={TEXT_CLASS[status]}>
        {TEXT[status]}
      </p>
      {children}
    </div>
  );
}
