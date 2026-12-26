import type { z } from "zod";
import { InvalidLlmResponseError, type LlmProvider } from "@/llm/provider";

/**
 * Una llamada con su validación. Si la respuesta no valida, se reintenta una vez pasándole el error
 * (spec 6.2); si vuelve a fallar, InvalidLlmResponseError. `check` agrega controles que zod no puede hacer.
 * La usan el texto libre (plan 5), las sugerencias y el resumen semanal (plan 6).
 */
export async function callValidated<T>(
  provider: LlmProvider,
  system: string,
  user: string,
  jsonSchema: unknown,
  schema: z.ZodType<T>,
  check: (value: T) => string | null = () => null,
): Promise<T> {
  let message = user;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await provider.complete({ system, user: message, jsonSchema });
    const parsed = schema.safeParse(raw);
    const problem = parsed.success ? check(parsed.data) : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    if (parsed.success && problem === null) return parsed.data;
    message = `${user}\n\nTu respuesta anterior no validó: ${problem}. Respondé de nuevo respetando el formato.`;
  }
  throw new InvalidLlmResponseError("La respuesta del modelo no validó dos veces");
}
