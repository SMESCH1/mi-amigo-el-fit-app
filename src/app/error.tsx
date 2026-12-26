"use client";

import Link from "next/link";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-4">
      <h1 className="font-titulo text-[28px]">Algo salió mal</h1>
      <p className="text-[17px] text-texto-2">No pudimos mostrar esta pantalla. Probá de nuevo en un momento.</p>
      <button type="button" onClick={() => retry()} className="boton mt-2">
        Reintentar
      </button>
      <Link href="/" className="boton-suave">
        Volver a Hoy
      </Link>
    </main>
  );
}
