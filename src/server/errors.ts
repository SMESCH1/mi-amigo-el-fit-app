import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { ZodError } from "zod";

/** Lo que devuelve toda acción. Los componentes cliente lo importan con `import type`. */
export type ActionResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string> };

export const FORBIDDEN_RESULT: ActionResult = Object.freeze({ ok: false, error: "No autorizado" });
export const GENERIC_ERROR = "No se pudo guardar. Probá de nuevo.";

/** Error de validación de zod: el primer mensaje como error general y el primero de cada campo. */
export function invalidInput(error: ZodError): ActionResult {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    fieldErrors[key] ??= issue.message;
  }
  return { ok: false, error: error.issues[0]?.message ?? "Datos inválidos", fieldErrors };
}

/**
 * Un error de sistema de Node (fs, red: EACCES, ENOSPC, EEXIST, ECONNREFUSED) es un `Error` común, pero su mensaje trae
 * rutas y syscalls. Se reconoce por `code` o `syscall`. SqliteError también tiene `code`, pero ya cae afuera por su clase.
 */
function isSystemError(err: Error): boolean {
  const { code, syscall } = err as { code?: unknown; syscall?: unknown };
  return code !== undefined || syscall !== undefined;
}

/**
 * Los servicios del plan 1 tiran `Error` con mensajes para el usuario: esos se muestran.
 * Cualquier otra cosa (SqliteError, TypeError, errores de librerías, errores de sistema de Node) puede traer SQL, rutas
 * o detalles internos: se loguea y se muestra un mensaje genérico (spec, sección 9).
 */
export function toActionError(err: unknown): ActionResult {
  // redirect() y notFound() tiran un Error interno de Next: tiene que seguir de largo, no mostrarse.
  unstable_rethrow(err);
  if (err instanceof Error && Object.getPrototypeOf(err) === Error.prototype && !isSystemError(err)) {
    return { ok: false, error: err.message };
  }
  console.error("[action]", err);
  return { ok: false, error: GENERIC_ERROR };
}
