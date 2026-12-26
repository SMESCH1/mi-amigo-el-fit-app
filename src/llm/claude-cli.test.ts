import { readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClaudeCliError, ClaudeCliProvider, claudeArgs, jsonFrom, parseClaudeVersion, streamJsonInput, versionIsSupported } from "@/llm/claude-cli";

const FAKE = path.resolve("src/llm/fixtures/fake-claude.mjs");
const TOKEN = "token falso de prueba 7f3a";
const provider = (timeoutMs?: number) =>
  new ClaudeCliProvider({ token: TOKEN, model: "claude-sonnet-5-5", bin: process.execPath, binArgs: [FAKE], timeoutMs });
const ask = (scenario: string, p = provider()) => p.complete({ system: "sistema", user: `ESCENARIO:${scenario}`, jsonSchema: { type: "object" } });
/** Una "foto" de 8 bytes con la firma de un JPEG: el claude falso solo la cuenta. */
const IMAGE = { mediaType: "image/jpeg" as const, base64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString("base64") };
const askWithImage = (scenario: string, p = provider()) =>
  p.complete({ system: "sistema", user: `ESCENARIO:${scenario}`, jsonSchema: { type: "object" }, image: IMAGE });

async function failure(scenario: string, p = provider(), send = ask): Promise<ClaudeCliError> {
  const err = await send(scenario, p).then(
    () => null,
    (e: unknown) => e,
  );
  if (!(err instanceof ClaudeCliError)) throw new Error(`esperaba ClaudeCliError en ${scenario}, vino ${String(err)}`);
  return err;
}

/** Los directorios de cada llamada que hay ahora en el temporal del sistema. */
const claudeTemps = () => readdirSync(os.tmpdir()).filter((name) => /^claude-(cwd|home)-/.test(name));

/** Las que libuv agrega en Windows al entorno de un proceso hijo, aunque no se las pase. */
const LIBUV_WINDOWS = new Set(["HOMEDRIVE", "HOMEPATH", "LOGONSERVER", "SYSTEMDRIVE", "SYSTEMROOT", "TEMP", "USERDOMAIN", "USERNAME", "USERPROFILE", "WINDIR"]);

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("ClaudeCliProvider", () => {
  it("devuelve el JSON del resultado, aunque venga en un bloque de código, y guarda el evento de inicio", async () => {
    const p = provider();
    expect(await ask("ok", p)).toEqual({ ok: true });
    expect(p.lastInit).toEqual({ tools: 0, mcpServers: 0, model: "claude-sonnet-5-5", permissionMode: "default" });
  });

  it("sin imagen, los argumentos son literalmente los de producción, ya verificados: no cambian", async () => {
    const { args } = (await ask("argumentos")) as { args: string[] };
    expect(args).toEqual([
      "-p",
      "--output-format", "stream-json",
      "--verbose",
      "--no-session-persistence",
      "--permission-prompts", "none",
      "--permission-mode", "manual",
      "--strict-mcp-config",
      "--model", "claude-sonnet-5-5",
      "--disallowedTools", "*",
      "--max-turns", "3",
      "--system-prompt", 'sistema\n\nRespondé solo con un objeto JSON que cumpla este JSON Schema, sin texto alrededor:\n{"type":"object"}',
    ]);
  });

  it("corre sin herramientas, en modo manual, sin MCP, sin sesión, con el modelo y el JSON Schema en el prompt", async () => {
    const { args } = (await ask("argumentos")) as { args: string[] };
    expect(args).toEqual(claudeArgs("claude-sonnet-5-5", args[args.indexOf("--system-prompt") + 1]));
    expect(args).toEqual(expect.arrayContaining(["-p", "--disallowedTools", "*", "--permission-mode", "manual", "--strict-mcp-config", "--no-session-persistence"]));
    expect(args[args.indexOf("--output-format") + 1]).toBe("stream-json");
    expect(args[args.indexOf("--system-prompt") + 1]).toContain('{"type":"object"}');
  });

  it("arma el entorno desde cero: exactamente estas variables, con HOME y TMPDIR propios de la llamada", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "no-tiene-que-pasar");
    vi.stubEnv("HC_PING_URL", "https://hc-ping.com/secreto");
    const { keys, home, tmpdir, cwd } = (await ask("entorno")) as { keys: string[]; home: string; tmpdir: string; cwd: string };
    expect(keys.filter((key) => !LIBUV_WINDOWS.has(key.toUpperCase()))).toEqual([
      "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC",
      "CLAUDE_CODE_OAUTH_TOKEN",
      "DISABLE_AUTOUPDATER",
      "HOME",
      "LANG",
      "PATH",
      "TMPDIR",
    ]);
    expect(home).toMatch(/claude-home-/);
    expect(tmpdir).toBe(home);
    expect(cwd).toMatch(/claude-cwd-/);
  });

  it.each(["herramientas", "mcp", "modelo", "modo", "sin-inicio", "inicio-tarde"])(
    "corta y marca como inseguro lo que es de la instalación: %s",
    async (scenario) => {
      const err = await failure(scenario);
      expect(err.kind).toBe("unsafe");
      expect(err.message).not.toContain(TOKEN);
    },
  );

  it("si el resultado llega antes del evento de inicio, no vale aunque el inicio llegue después", async () => {
    expect((await failure("inicio-tarde")).message).toContain("llegó el resultado antes del evento de inicio");
  });

  it.each(["tool-use", "tool-result", "server-tool-use", "mcp-tool-use", "denegaciones", "token", "token-escapado"])(
    "corta y marca como prohibido lo que depende de la entrada: %s",
    async (scenario) => {
      const err = await failure(scenario);
      expect(err.kind).toBe("forbidden");
      expect(err.message).not.toContain(TOKEN);
    },
  );

  it("permission_denials vacío no es una denegación", async () => {
    expect(await ask("denegaciones-vacias")).toEqual({ ok: true });
  });

  it("distingue el límite de uso, la autenticación y los demás errores, sin el token en el mensaje", async () => {
    expect((await failure("limite")).kind).toBe("limit");
    const auth = await failure("auth");
    expect(auth.kind).toBe("system");
    expect(auth.message).not.toContain(TOKEN);
    expect((await failure("error")).kind).toBe("transient");
  });

  it("un resultado bueno con código de salida 1 no vale: se clasifica como error", async () => {
    const err = await failure("codigo-uno");
    expect(err.kind).toBe("transient");
    expect(err.message).toContain("código 1");
  });

  it("un texto que no es JSON vuelve como undefined (zod lo rechaza y se reintenta)", async () => {
    expect(await ask("no-json")).toBeUndefined();
  });

  it("mata el proceso si tarda más del plazo", async () => {
    const err = await failure("colgado", provider(500));
    expect(err.kind).toBe("timeout");
  });

  it("si el resultado ya llegó y claude queda colgado, al vencer el plazo lo mata y devuelve el resultado", async () => {
    const start = Date.now();
    expect(await ask("resultado-y-colgado", provider(1500))).toEqual({ ok: true });
    expect(Date.now() - start).toBeLessThan(4500);
  });

  it("con el plazo por defecto, a un claude colgado después del resultado lo mata a los ~5 s y devuelve el resultado", async () => {
    const start = Date.now();
    expect(await ask("resultado-y-colgado")).toEqual({ ok: true });
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(4500);
    expect(elapsed).toBeLessThan(12_000);
  }, 20_000);

  // En Linux (producción) el nieto retiene los pipes y el caso ejerce el cierre al segundo; en Windows no los retiene.
  it("un nieto que heredó los pipes no demora la respuesta: al salir claude, los pipes se cierran al segundo", async () => {
    const start = Date.now();
    expect(await ask("nieto")).toEqual({ ok: true });
    expect(Date.now() - start).toBeLessThan(3000);
  }, 10_000);

  it("después de matar a claude no quedan directorios temporales de la llamada", async () => {
    const before = new Set(claudeTemps());
    for (const scenario of ["herramientas", "tool-use", "denegaciones", "inicio-tarde"]) await failure(scenario);
    expect((await failure("colgado", provider(500))).kind).toBe("timeout");
    expect(await ask("resultado-y-colgado", provider(1000))).toEqual({ ok: true });
    expect(claudeTemps().filter((name) => !before.has(name))).toEqual([]);
  }, 20_000);

  it("si claude no existe, es un error de sistema", async () => {
    const p = new ClaudeCliProvider({ token: TOKEN, model: "claude-sonnet-5-5", bin: path.resolve("no-existe-claude") });
    expect((await failure("ok", p)).kind).toBe("system");
  });
});

describe("ClaudeCliProvider con imagen (plan 7, ADR-0009)", () => {
  it("con imagen suma --input-format stream-json; el resto de los argumentos no cambia", async () => {
    const { args } = (await askWithImage("argumentos")) as { args: string[] };
    const system = args[args.indexOf("--system-prompt") + 1];
    expect(args).toEqual(claudeArgs("claude-sonnet-5-5", system, { streamInput: true }));
    expect(args[args.indexOf("--input-format") + 1]).toBe("stream-json");
  });

  it("sin imagen no hay --input-format: el texto va crudo por stdin, como siempre", async () => {
    const { args } = (await ask("argumentos")) as { args: string[] };
    expect(args).not.toContain("--input-format");
    expect(await ask("imagen")).toEqual({ streaming: false, stdin: "ESCENARIO:imagen" });
  });

  it("la imagen llega como bloque base64 antes del texto del mensaje, en una sola línea JSON", async () => {
    expect(await askWithImage("imagen")).toEqual({
      streaming: true,
      lines: 1,
      type: "user",
      role: "user",
      parent: null,
      blocks: ["image", "text"],
      sourceType: "base64",
      mediaType: "image/jpeg",
      bytes: 8,
      text: "ESCENARIO:imagen",
    });
  });

  it("con imagen, el evento de inicio se sigue verificando", async () => {
    const err = await askWithImage("herramientas").then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ClaudeCliError);
    expect((err as ClaudeCliError).kind).toBe("unsafe");
  });

  it.each(["tool-use", "denegaciones", "token", "token-escapado"])(
    "con imagen, corta y marca como prohibido lo que depende de la entrada: %s",
    async (scenario) => {
      const err = await failure(scenario, provider(), askWithImage);
      expect(err.kind).toBe("forbidden");
      expect(err.message).not.toContain(TOKEN);
    },
  );
});

describe("utilidades", () => {
  it("jsonFrom saca el JSON de un bloque o del texto entero", () => {
    expect(jsonFrom('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(jsonFrom(' {"a":2} ')).toEqual({ a: 2 });
    expect(jsonFrom("nada")).toBeUndefined();
  });

  it("versiones: 2.1.274 o más, leída al principio de la salida", () => {
    expect(parseClaudeVersion("2.1.285 (Claude Code)")).toEqual([2, 1, 285]);
    expect(parseClaudeVersion("  2.1.285\n")).toEqual([2, 1, 285]);
    expect(parseClaudeVersion("basura")).toBeNull();
    expect(parseClaudeVersion("aviso: node 1.2.3\n2.1.285 (Claude Code)")).toBeNull();
    expect(versionIsSupported([2, 1, 285])).toBe(true);
    expect(versionIsSupported([2, 1, 274])).toBe(true);
    expect(versionIsSupported([2, 1, 79])).toBe(false);
    expect(versionIsSupported([3, 0, 0])).toBe(true);
  });

  it("claudeArgs con streamInput suma --input-format stream-json después de la salida", () => {
    const plain = claudeArgs("m", "s");
    expect(claudeArgs("m", "s", { streamInput: true })).toEqual([...plain.slice(0, 3), "--input-format", "stream-json", ...plain.slice(3)]);
  });

  it("streamJsonInput: una línea terminada en salto de línea, con la imagen primero y el texto después", () => {
    const line = streamJsonInput('texto con "comillas"\ny un salto', IMAGE);
    expect(line.endsWith("\n")).toBe(true);
    expect(line.slice(0, -1)).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({
      type: "user",
      message: {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: IMAGE.base64 } },
          { type: "text", text: 'texto con "comillas"\ny un salto' },
        ],
      },
      parent_tool_use_id: null,
    });
  });
});
