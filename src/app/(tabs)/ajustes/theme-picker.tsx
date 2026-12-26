"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import { applyTema, parseTema, readStoredTema, storeTema, type Tema } from "@/ui/tema";

const OPTIONS: Array<{ tema: Tema; label: string }> = [
  { tema: "auto", label: "Automático" },
  { tema: "claro", label: "Claro" },
  { tema: "oscuro", label: "Oscuro" },
];

// El tema aplicado es el data-tema de <html> (lo pone public/tema.js al cargar). Solo lo cambia este
// componente, así que alcanza con avisarles a los suscriptores después de cada cambio.
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Tema {
  return parseTema(document.documentElement.getAttribute("data-tema"));
}

// En el servidor no hay localStorage: sale Automático y, al hidratar, React lee el tema real sin error.
function getServerSnapshot(): Tema {
  return "auto";
}

function setTema(tema: Tema) {
  applyTema(document, tema);
  for (const listener of listeners) listener();
}

/** Apariencia: Automático sigue al iPhone; Claro y Oscuro fuerzan el tema en este dispositivo. */
export function ThemePicker() {
  const tema = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // En desarrollo, el remontaje de Strict Mode le saca a <html> el atributo que puso tema.js
  // (guía "preventing-flash-before-hydration" de Next). En producción ya coincide y no cambia nada.
  useLayoutEffect(() => {
    const stored = readStoredTema(localStorage);
    if (stored !== getSnapshot()) setTema(stored);
  }, []);

  function choose(next: Tema) {
    storeTema(localStorage, next);
    setTema(next);
  }

  return (
    <fieldset>
      <legend className="sr-only">Apariencia</legend>
      <div className="grid grid-cols-3 rounded-[10px] bg-linea/60 p-0.5 text-center text-[15px]">
        {OPTIONS.map((option) => {
          const checked = tema === option.tema;
          return (
            <label
              key={option.tema}
              className={`relative inline-flex min-h-11 items-center justify-center rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-acento ${checked ? "bg-tarjeta font-semibold" : "text-texto-2"}`}
            >
              {/* El radio cubre la opción entera, invisible: el toque y el teclado van al control nativo. */}
              <input
                type="radio"
                name="tema"
                value={option.tema}
                checked={checked}
                onChange={() => choose(option.tema)}
                className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-lg opacity-0"
              />
              {option.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
