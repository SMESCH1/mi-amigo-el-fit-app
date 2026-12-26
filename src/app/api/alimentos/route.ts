import type { NextRequest } from "next/server";
import { getUser } from "@/server/auth";
import { getAppDb } from "@/server/db";
import { searchQuerySchema } from "@/server/schemas";
import { searchFoodHits } from "@/ui/view-models/agregar";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Búsqueda mientras se escribe. Es un GET y no una server action porque Next despacha las acciones
 * de a una por cliente: cada tecla esperaría a la anterior. Los recientes y frecuentes los trae la
 * página del servidor; acá solo se busca.
 */
export async function GET(request: NextRequest) {
  if (!(await getUser())) return Response.json({ error: "No autorizado" }, { status: 403, headers: NO_STORE });
  const parsed = searchQuerySchema.safeParse(request.nextUrl.searchParams.get("q") ?? "");
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Búsqueda inválida" }, { status: 400, headers: NO_STORE });
  }
  const result = parsed.data ? searchFoodHits(getAppDb(), parsed.data) : { items: [], partial: false, corrected: false };
  return Response.json(result, { headers: NO_STORE });
}
