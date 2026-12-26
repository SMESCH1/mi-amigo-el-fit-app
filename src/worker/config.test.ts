import { describe, expect, it } from "vitest";
import { loadWorkerConfig } from "@/worker/config";

const BASE = { CLAUDE_CODE_OAUTH_TOKEN: "tok", DATABASE_PATH: "/data/fit.db" };

describe("loadWorkerConfig", () => {
  it("por defecto usa claude con Sonnet 5.5, cada 5 segundos", () => {
    expect(loadWorkerConfig(BASE)).toMatchObject({
      provider: "claude", token: "tok", model: "claude-sonnet-5-5", pollMs: 5000, hcPingUrl: null, databasePath: "/data/fit.db",
    });
  });

  it("no arranca con una variable que cambiaría la credencial o el destino", () => {
    for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE", "ANTHROPIC_BASE_URL"]) {
      expect(() => loadWorkerConfig({ ...BASE, [name]: "x" })).toThrow(`variable prohibida en el entorno del worker: ${name}`);
    }
  });

  it("los errores nombran la variable, nunca el valor", () => {
    expect(() => loadWorkerConfig({ ...BASE, ANTHROPIC_API_KEY: "sk-ant-secreto" })).toThrow(
      /^variable prohibida en el entorno del worker: ANTHROPIC_API_KEY$/,
    );
  });

  it("con claude, el token es obligatorio", () => {
    expect(() => loadWorkerConfig({ DATABASE_PATH: "/data/fit.db" })).toThrow("falta CLAUDE_CODE_OAUTH_TOKEN");
  });

  it("el proveedor falso solo con NODE_ENV=test", () => {
    expect(loadWorkerConfig({ LLM_PROVIDER: "fake", NODE_ENV: "test" }).provider).toBe("fake");
    expect(() => loadWorkerConfig({ LLM_PROVIDER: "fake", NODE_ENV: "production" })).toThrow("LLM_PROVIDER=fake solo en tests");
    expect(() => loadWorkerConfig({ ...BASE, LLM_PROVIDER: "ollama" })).toThrow("LLM_PROVIDER desconocido");
  });

  it("modelo, Healthchecks, fecha del token y período, validados", () => {
    expect(loadWorkerConfig({ ...BASE, LLM_MODEL: "claude-opus-5-5" }).model).toBe("claude-opus-5-5");
    expect(() => loadWorkerConfig({ ...BASE, LLM_MODEL: "x; rm -rf" })).toThrow("LLM_MODEL inválido");
    expect(loadWorkerConfig({ ...BASE, HC_PING_URL: "https://hc-ping.com/abc" }).hcPingUrl).toBe("https://hc-ping.com/abc");
    expect(loadWorkerConfig({ ...BASE, HC_PING_URL: "http://inseguro" }).hcPingUrl).toBeNull();
    expect(loadWorkerConfig({ ...BASE, CLAUDE_TOKEN_EMITIDO: "2026-11-12" }).tokenIssued).toBe("2026-11-12");
    expect(loadWorkerConfig({ ...BASE, CLAUDE_TOKEN_EMITIDO: "ayer" }).tokenIssued).toBeNull();
    expect(loadWorkerConfig({ ...BASE, WORKER_POLL_MS: "300" }).pollMs).toBe(300);
    expect(loadWorkerConfig({ ...BASE, WORKER_POLL_MS: "abc" }).pollMs).toBe(5000);
  });

  it("las tareas programadas solo se apagan en los tests", () => {
    expect(loadWorkerConfig(BASE).scheduler).toBe(true);
    expect(loadWorkerConfig({ LLM_PROVIDER: "fake", NODE_ENV: "test", WORKER_SCHEDULER: "off" }).scheduler).toBe(false);
    expect(() => loadWorkerConfig({ ...BASE, WORKER_SCHEDULER: "off" })).toThrow("WORKER_SCHEDULER=off solo en tests");
    expect(() => loadWorkerConfig({ ...BASE, WORKER_SCHEDULER: "a veces" })).toThrow("WORKER_SCHEDULER inválido");
  });
});
