/** Header que agrega `tailscale serve` con el login de quien hace el request. */
export const TAILSCALE_LOGIN_HEADER = "tailscale-user-login";

export type IdentityEnv = {
  ALLOWED_TAILSCALE_LOGIN?: string;
  DEV_TAILSCALE_LOGIN?: string;
  NODE_ENV?: string;
};

export type IdentityResult =
  | { ok: true; login: string }
  | { ok: false; reason: "missing-header" | "not-allowed" | "not-configured" };

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/**
 * Fail closed: sin login permitido configurado, rechaza todo.
 * DEV_TAILSCALE_LOGIN reemplaza al header solo con NODE_ENV=development.
 */
export function checkIdentity(headers: Headers, env: IdentityEnv): IdentityResult {
  const allowed = normalize(env.ALLOWED_TAILSCALE_LOGIN);
  if (!allowed) return { ok: false, reason: "not-configured" };

  let login = normalize(headers.get(TAILSCALE_LOGIN_HEADER));
  if (!login && env.NODE_ENV === "development") login = normalize(env.DEV_TAILSCALE_LOGIN);
  if (!login) return { ok: false, reason: "missing-header" };

  return login === allowed ? { ok: true, login } : { ok: false, reason: "not-allowed" };
}
