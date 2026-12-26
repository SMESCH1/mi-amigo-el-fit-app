"use client";

import { useState, type ChangeEvent } from "react";
import { readLabelAction } from "@/server/actions/label";
import { ActionMessage } from "@/ui/components/action-message";
import { LabelPhotoProblem, prepareLabelPhoto } from "@/ui/jpeg-photo";
import { useActionForm } from "@/ui/use-action-form";

/**
 * "Leer la etiqueta con una foto" (plan 7). La foto se achica en el teléfono a un JPEG de 1600 px y va a readLabelAction
 * con de dónde viene el alta (`hidden`). La acción vuelve con ?etiqueta=, donde se ve "Leyendo la etiqueta…".
 */
export function LabelPhotoButton({ hidden }: { hidden: Record<string, string> }) {
  const { state, pending, submit } = useActionForm(readLabelAction);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const working = preparing || pending;

  async function onPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // así la misma foto otra vez también dispara change
    if (!file) return;
    setProblem(null);
    setPreparing(true);
    let photo: Blob;
    try {
      photo = await prepareLabelPhoto(file);
    } catch (err) {
      setPreparing(false);
      setProblem(err instanceof LabelPhotoProblem ? err.message : "No se pudo preparar la foto. Probá de nuevo.");
      return;
    }
    const data = new FormData();
    for (const [name, value] of Object.entries(hidden)) data.set(name, value);
    data.set("foto", photo, "etiqueta.jpg");
    // En el mismo tick que submit: el botón pasa de "preparando" a "pending" sin parpadear.
    setPreparing(false);
    submit(data);
  }

  return (
    <div className="mb-3 flex flex-col gap-1.5">
      {/* El input va adentro del label, como en el escáner: así el label muestra el foco del teclado. */}
      <label className="boton-suave w-full has-[:disabled]:opacity-60 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-acento">
        {working ? "Subiendo la foto…" : "Leer la etiqueta con una foto"}
        <input type="file" accept="image/*" capture="environment" disabled={working} onChange={onPhoto} className="sr-only" />
      </label>
      {/* Siempre montado y fuera del label (que es el nombre del input): VoiceOver anuncia el cambio, no un role que nace con el texto. */}
      <span className="sr-only" role="status">
        {working ? "Subiendo la foto…" : ""}
      </span>
      <p className="text-[13px] text-texto-2">Sacale una foto a la tabla nutricional. La lee Claude, y la foto no se guarda.</p>
      {problem && (
        <p role="alert" className="aviso text-[15px]">
          {problem}
        </p>
      )}
      <ActionMessage state={state} />
    </div>
  );
}
