import "server-only";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { checkIdentity } from "@/auth/tailscale";

export type User = { login: string };

/**
 * Identidad del request (ADR-0005). `await headers()` la vuelve una lectura de request: todo lo que
 * venga después no se prerenderiza en el build. React `cache` la memoiza dentro de un render;
 * en acciones y route handlers se vuelve a calcular.
 */
export const getUser = cache(async (): Promise<User | null> => {
  const identity = checkIdentity(await headers(), {
    ALLOWED_TAILSCALE_LOGIN: process.env.ALLOWED_TAILSCALE_LOGIN,
    DEV_TAILSCALE_LOGIN: process.env.DEV_TAILSCALE_LOGIN,
    NODE_ENV: process.env.NODE_ENV,
  });
  return identity.ok ? { login: identity.login } : null;
});

/**
 * Lo primero de cada componente de página que lee datos. Sin identidad, la ruta responde como si
 * no existiera (`notFound`). `forbidden()` pediría `experimental.authInterrupts`, y el proxy ya
 * corta con 403 antes de llegar acá: esto es la segunda barrera.
 */
export async function requireUser(): Promise<User> {
  const user = await getUser();
  if (!user) notFound();
  // Después de la identidad: el reloj y la base de lo que sigue corren por request, no en el prerender.
  await connection();
  return user;
}
