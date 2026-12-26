import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";

afterEach(() => {
  vi.unstubAllEnvs();
});

function request(login?: string): NextRequest {
  const headers = new Headers();
  if (login) headers.set("Tailscale-User-Login", login);
  return new NextRequest("http://localhost:3000/", { headers });
}

describe("proxy", () => {
  it("deja pasar el login permitido y corta el resto con 403", async () => {
    vi.stubEnv("ALLOWED_TAILSCALE_LOGIN", "yo@example.com");
    vi.stubEnv("NODE_ENV", "production");
    expect(proxy(request("yo@example.com")).status).toBe(200);
    const res = proxy(request("otro@example.com"));
    expect(res.status).toBe(403);
    expect(await res.text()).toBe("Forbidden");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(proxy(request()).status).toBe(403);
  });

  it("sin login permitido configurado corta todo", () => {
    vi.stubEnv("ALLOWED_TAILSCALE_LOGIN", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(proxy(request("yo@example.com")).status).toBe(403);
  });
});
