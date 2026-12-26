"use client";

import { useRouter } from "next/navigation";
import { Fragment, type ReactNode } from "react";

/**
 * Con Cache Components, Next esconde las rutas con <Activity> en vez de desmontarlas, y al volver
 * restaura su estado: lo escrito en el buscador, los gramos, los mensajes y las confirmaciones a medio
 * hacer. La hoja de carga es un trámite que arranca de cero cada vez, así que se remonta en cada
 * navegación nueva (push o replace, como un Link desde Hoy). `bfcacheId` no cambia en atrás y adelante
 * del navegador, que siguen restaurando el estado (guía "Preserving UI state" de Next 16).
 */
export function FreshOnNavigate({ children }: { children: ReactNode }) {
  const { bfcacheId } = useRouter();
  return <Fragment key={bfcacheId}>{children}</Fragment>;
}
