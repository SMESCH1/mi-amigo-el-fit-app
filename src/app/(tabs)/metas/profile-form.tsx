"use client";

import { useState } from "react";
import type { Objective } from "@/db/schema";
import type { ProfileInput } from "@/profile/service";
import { saveProfileAction } from "@/server/actions/metas";
import { ActionMessage } from "@/ui/components/action-message";
import { formatDecimal, formatInputNumber, formatLongDate } from "@/ui/format";
import { ACTIVITY_LABELS, OBJECTIVE_LABELS, SEX_LABELS } from "@/ui/labels";
import { useActionForm } from "@/ui/use-action-form";

export function ProfileForm({
  profile,
  weightKg,
  lastWeight,
}: {
  profile: ProfileInput | null;
  weightKg: number | null;
  lastWeight: { kg: number; date: string } | null;
}) {
  const { state, pending, saved, onSubmit } = useActionForm(saveProfileAction);
  // El asistente de metas (plan 8) puede cambiar el objetivo. Con Activity, esta pestaña sigue montada y un select con
  // defaultValue mostraría el de antes: el objetivo es controlado y toma el del perfil cuando cambia.
  const [selectedObjective, setSelectedObjective] = useState<Objective>(profile?.objective ?? "mantener");
  const [seenObjective, setSeenObjective] = useState(profile?.objective);
  if (seenObjective !== profile?.objective) {
    setSeenObjective(profile?.objective);
    setSelectedObjective(profile?.objective ?? "mantener");
  }
  return (
    <form onSubmit={onSubmit} aria-labelledby="perfil" className="tarjeta flex flex-col gap-3">
      <h2 id="perfil" className="text-[17px] font-semibold">
        Tu perfil
      </h2>
      <fieldset>
        <legend className="etiqueta mb-1">Sexo</legend>
        <div className="flex gap-4">
          {Object.entries(SEX_LABELS).map(([sex, label]) => (
            <label key={sex} className="flex min-h-11 items-center gap-2 text-[17px]">
              <input type="radio" name="sex" value={sex} defaultChecked={profile?.sex === sex} className="size-5 accent-acento" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="etiqueta" htmlFor="birthDate">
        Fecha de nacimiento
      </label>
      <input id="birthDate" name="birthDate" type="date" defaultValue={profile?.birthDate} className="campo -mt-2" />
      <label className="etiqueta" htmlFor="heightCm">
        Altura (cm)
      </label>
      <input
        id="heightCm"
        name="heightCm"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={profile ? formatInputNumber(profile.heightCm) : ""}
        className="campo -mt-2 font-dato"
      />
      <label className="etiqueta" htmlFor="activityLevel">
        Actividad
      </label>
      <select id="activityLevel" name="activityLevel" defaultValue={profile?.activityLevel ?? "moderada"} className="campo -mt-2">
        {Object.entries(ACTIVITY_LABELS).map(([level, label]) => (
          <option key={level} value={level}>
            {label}
          </option>
        ))}
      </select>
      <label className="etiqueta" htmlFor="objective">
        Objetivo
      </label>
      <select
        id="objective"
        name="objective"
        value={selectedObjective}
        onChange={(e) => setSelectedObjective(e.target.value as Objective)}
        className="campo -mt-2"
      >
        {Object.entries(OBJECTIVE_LABELS).map(([objective, label]) => (
          <option key={objective} value={objective}>
            {label}
          </option>
        ))}
      </select>
      <label className="etiqueta" htmlFor="weightKg">
        Peso de hoy (kg)
      </label>
      {lastWeight && (
        <p className="-mt-2 text-[13px] text-texto-2">
          Último registro: {formatDecimal(lastWeight.kg)} kg ({formatLongDate(lastWeight.date)}). Si lo dejás vacío, queda ese.
        </p>
      )}
      <input
        id="weightKg"
        name="weightKg"
        inputMode="decimal"
        autoComplete="off"
        defaultValue={weightKg === null ? "" : formatInputNumber(weightKg)}
        className="campo -mt-2 font-dato"
      />
      <button disabled={pending} className="boton mt-1">
        Guardar perfil
      </button>
      {saved && (
        <p role="status" className="text-[15px] text-texto-2">
          Perfil guardado
        </p>
      )}
      <ActionMessage state={state} />
    </form>
  );
}
