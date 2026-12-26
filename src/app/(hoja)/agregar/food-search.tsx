"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Meal } from "@/db/schema";
import { formatInt } from "@/ui/format";
import { SOURCE_LABELS } from "@/ui/labels";
import { agregarFoodHref } from "@/ui/params";
import type { FoodHit, FoodSuggestions } from "@/ui/view-models/agregar";

type Fetched = { query: string; items: FoodHit[]; partial: boolean; corrected: boolean } | { query: string; error: string };
type SearchBody = { items?: FoodHit[]; partial?: boolean; corrected?: boolean; error?: string };

const DEBOUNCE_MS = 200;
const MIN_CHARS = 2;
const SEARCH_ERROR = "No se pudo buscar. Revisá la conexión y probá de nuevo.";

function FoodList({
  title,
  items,
  date,
  meal,
  entryId,
}: {
  title?: string;
  items: FoodHit[];
  date: string;
  meal: Meal;
  entryId?: number;
}) {
  if (items.length === 0) return null;
  return (
    <section className="mb-4">
      {title && <h2 className="etiqueta mx-4 mb-1.5">{title}</h2>}
      <ul className="lista">
        {items.map((food) => (
          <li key={food.id} className="fila p-0">
            <Link href={agregarFoodHref(food.id, date, meal, entryId)} className="flex w-full items-center justify-between gap-3 px-4 py-[11px]">
              <span>
                <span className="block text-base">{food.name}</span>
                <span className="block font-dato text-[12px] text-texto-2">
                  {[`${formatInt(food.kcal)} kcal/100 g`, food.brand, SOURCE_LABELS[food.source], food.verified ? null : "sin verificar"]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <span aria-hidden="true" className="shrink-0 text-[17px] text-texto-2">
                ›
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Búsqueda mientras se escribe contra GET /api/alimentos, con 200 ms de espera y AbortController
 * para descartar respuestas viejas. Con el campo vacío muestra los recientes y frecuentes que trajo
 * la página.
 */
export function FoodSearch({
  date,
  meal,
  initial,
  initialQuery,
  entryId,
}: {
  date: string;
  meal: Meal;
  initial: FoodSuggestions;
  initialQuery?: string;
  entryId?: number;
}) {
  const [query, setQuery] = useState(initialQuery ?? "");
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const q = query.trim();

  useEffect(() => {
    if (q.length < MIN_CHARS) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/alimentos?q=${encodeURIComponent(q)}`, { signal: controller.signal, cache: "no-store" });
        let body: SearchBody | null = null;
        try {
          body = (await res.json()) as SearchBody;
        } catch {
          body = null;
        }
        if (controller.signal.aborted) return;
        if (res.ok && body && Array.isArray(body.items)) {
          setFetched({ query: q, items: body.items, partial: body.partial === true, corrected: body.corrected === true });
        } else {
          setFetched({ query: q, error: !res.ok && body && typeof body.error === "string" ? body.error : SEARCH_ERROR });
        }
      } catch {
        if (controller.signal.aborted) return;
        setFetched({ query: q, error: SEARCH_ERROR });
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  const searching = q.length >= MIN_CHARS;
  const current = searching && fetched?.query === q ? fetched : null;

  return (
    <div>
      <label htmlFor="buscar" className="sr-only">
        Buscar alimento
      </label>
      <input
        id="buscar"
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        placeholder="Buscar alimento"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="campo mb-4"
      />
      {!q && (
        <>
          <FoodList title="Recientes" items={initial.recent} date={date} meal={meal} entryId={entryId} />
          <FoodList title="Frecuentes" items={initial.frequent} date={date} meal={meal} entryId={entryId} />
          {initial.recent.length === 0 && initial.frequent.length === 0 && (
            <p className="text-[15px] text-texto-2">Escribí para buscar en la base.</p>
          )}
        </>
      )}
      <p role="status" className="etiqueta">
        {searching && !current ? "Buscando…" : ""}
      </p>
      {current && "error" in current && (
        <p role="alert" className="aviso text-[15px]">
          {current.error}
        </p>
      )}
      {current && "items" in current && (
        <>
          {current.items.length > 0 && current.corrected && (
            // Lo corregido no es lo que se escribió (H21): "mate" puede traer "Mote".
            <p className="mb-2 text-[15px] text-texto-2">No encontré «{q}». Parecidos:</p>
          )}
          {current.items.length > 0 && current.partial && !current.corrected && (
            <p className="mb-2 text-[15px] text-texto-2">No encontré nada con todas las palabras. Estos tienen algunas.</p>
          )}
          <FoodList items={current.items} date={date} meal={meal} entryId={entryId} />
          {current.items.length === 0 && <p className="text-[15px] text-texto-2">No encontré “{q}”.</p>}
        </>
      )}
    </div>
  );
}
