/** Una imagen para la llamada (plan 7). Solo JPEG: el cliente convierte todo a JPEG, y Claude no acepta HEIC. */
export type LlmImage = { mediaType: "image/jpeg"; base64: string };

/**
 * Una llamada al modelo: prompt de sistema, mensaje, el JSON Schema de la respuesta y, si hace falta, una imagen.
 * Devuelve el JSON tal cual.
 */
export type LlmRequest = { system: string; user: string; jsonSchema: unknown; image?: LlmImage };

/** ADR-0002: el resto de la app no sabe qué modelo responde. */
export interface LlmProvider {
  readonly name: string;
  complete(request: LlmRequest): Promise<unknown>;
}

/** Red, límite de uso, timeout, evento de inicio que no coincide: se reintenta con backoff (spec 6.2). */
export class TransientLlmError extends Error {
  override name = "TransientLlmError";
}

/** La respuesta no valida después del reintento con el error: el job falla (spec 6.2). */
export class InvalidLlmResponseError extends Error {
  override name = "InvalidLlmResponseError";
}
