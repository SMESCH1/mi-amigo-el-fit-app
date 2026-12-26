import Link from "next/link";
import { Suspense } from "react";
import { deleteLearnedAliasAction } from "@/server/actions/foods";
import { requireUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { BackLink } from "@/ui/components/back-link";
import { ConfirmDelete } from "@/ui/components/confirm-delete";
import { Loading } from "@/ui/components/loading";
import { ALIMENTOS_HREF } from "@/ui/params";
import { listLearnedAliasRows } from "@/ui/view-models/ajustes";

/**
 * Plan 9, H13: los otros nombres que aprendió la app al corregir el texto libre, en alimentos de ARGENFOODS y Open Food
 * Facts. Uno mal aprendido cambia lo que devuelve la búsqueda: acá se borra. Los de los alimentos propios están en su
 * edición, con los que se cargaron a mano.
 */
export default function NombresAprendidosPage() {
  return (
    <main>
      <BackLink href="/ajustes" label="Ajustes" />
      <h1 className="mb-2 font-titulo text-[34px] leading-tight tracking-tight">Nombres aprendidos</h1>
      <p className="mb-4 text-[15px] text-texto-2">
        Cuando cambiás el alimento de una entrada sin revisar, la app aprende el nombre que leyó Claude para encontrarlo la
        próxima vez. Acá están los de ARGENFOODS y Open Food Facts; los de tus alimentos, en{" "}
        <Link href={ALIMENTOS_HREF} className="text-acento underline">
          Alimentos propios
        </Link>
        .
      </p>
      <Suspense fallback={<Loading />}>
        <NombresContent />
      </Suspense>
    </main>
  );
}

async function NombresContent() {
  await requireUser();
  const rows = listLearnedAliasRows(getAppDb());
  if (rows.length === 0) {
    return <p className="text-[15px] text-texto-2">Todavía no aprendí ningún nombre de ARGENFOODS ni de Open Food Facts.</p>;
  }
  return (
    <ul className="lista">
      {rows.map((row) => (
        <li key={`${row.foodId}-${row.alias}`} className="fila">
          <span className="min-w-0">
            <span className="block text-[17px]">{row.alias}</span>
            <span className="block font-dato text-[12px] text-texto-2">{row.foodName}</span>
          </span>
          <ConfirmDelete
            action={deleteLearnedAliasAction}
            hidden={{ foodId: String(row.foodId), alias: row.alias }}
            label={`Borrar el nombre ${row.alias} de ${row.foodName}`}
          />
        </li>
      ))}
    </ul>
  );
}
