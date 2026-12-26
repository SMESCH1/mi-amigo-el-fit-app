import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-4">
      <h1 className="font-titulo text-[28px]">No encontramos esa página</h1>
      <p className="text-[17px] text-texto-2">Puede que se haya borrado.</p>
      <Link href="/" className="boton mt-2">
        Volver a Hoy
      </Link>
    </main>
  );
}
