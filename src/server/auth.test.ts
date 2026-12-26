import { beforeEach, describe, expect, it, vi } from "vitest";
import { getUser, requireUser } from "@/server/auth";
import { ALLOWED_LOGIN, resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("next/server", async () => (await import("@/test/next-mocks")).nextMocks.server);
vi.mock("next/navigation", async () => (await import("@/test/next-mocks")).nextMocks.navigation);

beforeEach(() => {
  resetNextMocks();
});

describe("getUser", () => {
  it("devuelve el login permitido", async () => {
    expect(await getUser()).toEqual({ login: ALLOWED_LOGIN });
  });

  it("devuelve null sin header o con otro login", async () => {
    resetNextMocks({ login: null });
    expect(await getUser()).toBeNull();
    resetNextMocks({ login: "otro@example.com" });
    expect(await getUser()).toBeNull();
  });

  it("devuelve null si falta ALLOWED_TAILSCALE_LOGIN", async () => {
    vi.stubEnv("ALLOWED_TAILSCALE_LOGIN", "");
    expect(await getUser()).toBeNull();
  });
});

describe("requireUser", () => {
  it("deja pasar al usuario permitido", async () => {
    expect(await requireUser()).toEqual({ login: ALLOWED_LOGIN });
  });

  it("sin identidad responde como si la ruta no existiera", async () => {
    resetNextMocks({ login: null });
    await expect(requireUser()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });
});
