import { describe, expect, it } from "vitest";
import { checkIdentity, TAILSCALE_LOGIN_HEADER } from "@/auth/tailscale";

const ALLOWED = "yo@example.com";

function headers(login?: string): Headers {
  const h = new Headers();
  if (login !== undefined) h.set(TAILSCALE_LOGIN_HEADER, login);
  return h;
}

describe("checkIdentity", () => {
  it("acepta el login permitido, sin importar mayúsculas ni espacios", () => {
    expect(checkIdentity(headers(" Yo@Example.com "), { ALLOWED_TAILSCALE_LOGIN: ALLOWED })).toEqual({
      ok: true,
      login: "yo@example.com",
    });
  });

  it("rechaza otro login y la falta de header", () => {
    expect(checkIdentity(headers("otro@example.com"), { ALLOWED_TAILSCALE_LOGIN: ALLOWED })).toEqual({
      ok: false,
      reason: "not-allowed",
    });
    expect(checkIdentity(headers(), { ALLOWED_TAILSCALE_LOGIN: ALLOWED })).toEqual({
      ok: false,
      reason: "missing-header",
    });
  });

  it("rechaza todo si no hay login permitido configurado", () => {
    expect(checkIdentity(headers(ALLOWED), {})).toEqual({ ok: false, reason: "not-configured" });
    expect(checkIdentity(headers(ALLOWED), { ALLOWED_TAILSCALE_LOGIN: "  " })).toEqual({
      ok: false,
      reason: "not-configured",
    });
  });

  it("usa DEV_TAILSCALE_LOGIN solo en desarrollo", () => {
    const env = { ALLOWED_TAILSCALE_LOGIN: ALLOWED, DEV_TAILSCALE_LOGIN: ALLOWED };
    expect(checkIdentity(headers(), { ...env, NODE_ENV: "development" })).toEqual({ ok: true, login: ALLOWED });
    expect(checkIdentity(headers(), { ...env, NODE_ENV: "production" })).toEqual({
      ok: false,
      reason: "missing-header",
    });
    expect(checkIdentity(headers(), { ...env, NODE_ENV: "test" })).toEqual({ ok: false, reason: "missing-header" });
  });

  it("rechaza dos valores del header aunque uno sea el permitido", () => {
    const h = new Headers();
    h.append(TAILSCALE_LOGIN_HEADER, ALLOWED);
    h.append(TAILSCALE_LOGIN_HEADER, "otro@example.com");
    expect(checkIdentity(h, { ALLOWED_TAILSCALE_LOGIN: ALLOWED })).toEqual({ ok: false, reason: "not-allowed" });
  });

  it("en desarrollo, DEV_TAILSCALE_LOGIN no tapa un header incorrecto", () => {
    const env = { ALLOWED_TAILSCALE_LOGIN: ALLOWED, DEV_TAILSCALE_LOGIN: ALLOWED, NODE_ENV: "development" };
    expect(checkIdentity(headers("otro@example.com"), env)).toEqual({ ok: false, reason: "not-allowed" });
  });
});
