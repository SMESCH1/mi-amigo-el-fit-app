import { afterEach, describe, expect, it, vi } from "vitest";

/** Carga next.config.ts de cero con estas variables de entorno: la config se arma al importar. */
async function loadConfig(env: Record<string, string>) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.resetModules();
  return (await import("../../next.config")).default;
}

async function headersFor(env: Record<string, string>) {
  const config = await loadConfig(env);
  if (!config.headers) throw new Error("next.config no define headers()");
  const rules = await config.headers();
  expect(rules).toHaveLength(1);
  expect(rules[0].source).toBe("/:path*");
  return Object.fromEntries(rules[0].headers.map((h) => [h.key, h.value]));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("next.config: headers de seguridad", () => {
  it("en producción manda CSP, HSTS y los headers básicos", async () => {
    const h = await headersFor({ NODE_ENV: "production" });
    expect(h["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(h["Strict-Transport-Security"]).toBe("max-age=63072000");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    expect(h["Cross-Origin-Resource-Policy"]).toBe("same-origin");
  });

  it("en desarrollo no manda CSP ni HSTS, para no romper el HMR", async () => {
    const h = await headersFor({ NODE_ENV: "development" });
    expect(h["Content-Security-Policy"]).toBeUndefined();
    expect(h["Strict-Transport-Security"]).toBeUndefined();
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("la CSP es exactamente la decidida: sin eval, sin orígenes externos y sin comodines", async () => {
    // Comparación exacta y en orden a propósito: aflojar la CSP (un *, un host externo, 'unsafe-eval')
    // obliga a tocar este test, y una directiva repetida también (el navegador aplica la primera).
    const csp = (await headersFor({ NODE_ENV: "production" }))["Content-Security-Policy"];
    const directives = csp
      .split(";")
      .map((d) => d.trim().split(/\s+/))
      .map(([name, ...values]) => [name, values.join(" ")]);
    expect(directives).toEqual([
      ["default-src", "'self'"],
      ["script-src", "'self' 'unsafe-inline' 'wasm-unsafe-eval'"],
      ["script-src-attr", "'none'"],
      ["style-src", "'self' 'unsafe-inline'"],
      ["img-src", "'self' blob: data:"],
      ["font-src", "'self'"],
      ["connect-src", "'self'"],
      ["manifest-src", "'self'"],
      ["worker-src", "'self'"],
      ["object-src", "'none'"],
      ["base-uri", "'self'"],
      ["form-action", "'self'"],
      ["frame-ancestors", "'none'"],
    ]);
  });

  it("deja la cámara solo a la app (el escáner) y niega micrófono, ubicación y pagos", async () => {
    const h = await headersFor({ NODE_ENV: "production" });
    expect(h["Permissions-Policy"]).toBe("camera=(self), microphone=(), geolocation=(), payment=()");
  });
});

describe("next.config: build de producción", () => {
  it("genera standalone y no se presenta como Next", async () => {
    const config = await loadConfig({ NODE_ENV: "production" });
    expect(config.output).toBe("standalone");
    expect(config.poweredByHeader).toBe(false);
  });

  it("toma el deploymentId y el host de tailscale serve del build", async () => {
    const config = await loadConfig({
      NODE_ENV: "production",
      DEPLOYMENT_ID: "3d7f7c0",
      APP_ORIGIN_HOST: "app.example.ts.net:8443",
    });
    expect(config.deploymentId).toBe("3d7f7c0");
    expect(config.experimental?.serverActions?.allowedOrigins).toEqual(["app.example.ts.net:8443"]);
  });

  it("sin esas variables no fija deploymentId ni orígenes extra", async () => {
    const config = await loadConfig({ NODE_ENV: "production", DEPLOYMENT_ID: "", APP_ORIGIN_HOST: "  " });
    expect(config.deploymentId).toBeUndefined();
    expect(config.experimental?.serverActions?.allowedOrigins).toEqual([]);
  });

  it("rechaza un APP_ORIGIN_HOST con esquema o comodines", async () => {
    await expect(loadConfig({ NODE_ENV: "production", APP_ORIGIN_HOST: "*.ts.net:8443" })).rejects.toThrow(
      /APP_ORIGIN_HOST/,
    );
    await expect(
      loadConfig({ NODE_ENV: "production", APP_ORIGIN_HOST: "https://app.example.ts.net:8443" }),
    ).rejects.toThrow(/APP_ORIGIN_HOST/);
  });

  it("rechaza un DEPLOYMENT_ID que no sea un identificador simple", async () => {
    await expect(loadConfig({ NODE_ENV: "production", DEPLOYMENT_ID: "$Format:%h$" })).rejects.toThrow(
      /DEPLOYMENT_ID/,
    );
  });

  it("conserva Cache Components y la regla de Tailwind", async () => {
    const config = await loadConfig({ NODE_ENV: "production" });
    expect(config.cacheComponents).toBe(true);
    expect(config.turbopack?.rules?.["*.css"]).toBeDefined();
  });
});
