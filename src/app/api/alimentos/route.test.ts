import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/alimentos/route";
import { makeFood } from "@/test/factories";
import { resetNextMocks } from "@/test/next-mocks";

vi.mock("next/headers", async () => (await import("@/test/next-mocks")).nextMocks.headers);
vi.mock("@/server/db", async () => (await import("@/test/next-mocks")).nextMocks.db);

function get(q?: string) {
  const url = new URL("http://localhost/api/alimentos");
  if (q !== undefined) url.searchParams.set("q", q);
  return GET(new NextRequest(url));
}

beforeEach(() => {
  resetNextMocks();
});

describe("GET /api/alimentos", () => {
  it("busca y devuelve solo los campos de la lista, sin cache", async () => {
    const db = resetNextMocks();
    const arroz = makeFood(db, { name: "Arroz blanco hervido" });
    makeFood(db, { name: "Banana" });
    const res = await get("arroz");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      items: [{ id: arroz.id, name: "Arroz blanco hervido", brand: null, kcal: 100, source: "custom", verified: true }],
      partial: false,
      corrected: false,
    });
  });

  it("dice si corrigió un error de tipeo (H21)", async () => {
    const db = resetNextMocks();
    const banana = makeFood(db, { name: "Banana" });
    expect(await (await get("bannana")).json()).toEqual({
      items: [{ id: banana.id, name: "Banana", brand: null, kcal: 100, source: "custom", verified: true }],
      partial: false,
      corrected: true,
    });
  });

  it("sin texto devuelve una lista vacía", async () => {
    expect(await (await get("  ")).json()).toEqual({ items: [], partial: false, corrected: false });
    expect(await (await get()).json()).toEqual({ items: [], partial: false, corrected: false });
  });

  it("rechaza sin identidad", async () => {
    resetNextMocks({ login: null });
    const res = await get("arroz");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "No autorizado" });
  });

  it("rechaza búsquedas demasiado largas", async () => {
    const res = await get("a".repeat(81));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "La búsqueda puede tener hasta 80 letras" });
  });
});
