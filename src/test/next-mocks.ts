import { vi } from "vitest";
import type { Db } from "@/db/client";
import { testDb } from "@/test/db";

export const ALLOWED_LOGIN = "yo@example.com";

/** Estado que leen los mocks. Lo reinicia resetNextMocks() en cada test. */
export const nextState: { headers: Headers; db: Db | undefined } = { headers: new Headers(), db: undefined };

export const refreshMock = vi.fn();

/**
 * Reemplazos de next/headers, next/cache, next/server, next/navigation y @/server/db. En cada archivo de test:
 *   vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
 * (vi.mock se iza al principio del archivo, por eso el import va adentro de la factory).
 */
export const nextMocks = {
  headers: { headers: async () => nextState.headers },
  cache: { refresh: refreshMock },
  server: { connection: async (): Promise<void> => {} },
  navigation: {
    RedirectType: { push: "push", replace: "replace" },
    // Mismas formas que los errores reales de Next: un Error común con `digest`.
    redirect: (url: string, type: "push" | "replace" = "push"): never => {
      const error = new Error("NEXT_REDIRECT") as Error & { digest: string };
      error.digest = `NEXT_REDIRECT;${type};${url};307;`;
      throw error;
    },
    notFound: (): never => {
      const error = new Error("NEXT_HTTP_ERROR_FALLBACK;404") as Error & { digest: string };
      error.digest = "NEXT_HTTP_ERROR_FALLBACK;404";
      throw error;
    },
    unstable_rethrow: (err: unknown): void => {
      const digest = (err as { digest?: unknown } | null)?.digest;
      if (typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK"))) {
        throw err;
      }
    },
  },
  db: {
    getAppDb: (): Db => {
      if (!nextState.db) throw new Error("Falta llamar a resetNextMocks()");
      return nextState.db;
    },
  },
};

/** Base nueva en memoria, identidad válida (o la que se pida) y refresh sin llamadas. */
export function resetNextMocks({ login = ALLOWED_LOGIN }: { login?: string | null } = {}): Db {
  vi.unstubAllEnvs();
  vi.stubEnv("ALLOWED_TAILSCALE_LOGIN", ALLOWED_LOGIN);
  vi.stubEnv("NODE_ENV", "production");
  nextState.headers = new Headers(login ? { "tailscale-user-login": login } : {});
  nextState.db = testDb();
  refreshMock.mockClear();
  return nextState.db;
}

/** Corre una acción que termina en redirect() y devuelve la URL. Falla si la acción no redirigió. */
export async function expectRedirect(run: () => Promise<unknown>): Promise<string> {
  try {
    const result = await run();
    throw new Error(`La acción no redirigió: ${JSON.stringify(result)}`);
  } catch (err) {
    const digest = (err as { digest?: unknown } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT;")) return digest.split(";")[2];
    throw err;
  }
}

/** FormData a partir de un objeto. */
export function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
