// Claude falso para src/llm/claude-cli.test.ts: imprime un escenario según la marca ESCENARIO:<nombre> de stdin.
// Los eventos imitan la forma de los de claude -p 2.1.285 (misma forma que usa otro proyecto propio); no son grabados.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const input = readFileSync(0, "utf8");
const scenario = /ESCENARIO:([a-z-]+)/.exec(input)?.[1] ?? "ok";
const args = process.argv.slice(2);
const model = args[args.indexOf("--model") + 1];
const out = (value) => process.stdout.write(`${typeof value === "string" ? value : JSON.stringify(value)}\n`);
const init = (extra = {}) => out({ type: "system", subtype: "init", tools: [], mcp_servers: [], model, permissionMode: "default", ...extra });
const result = (text, extra = {}) => out({ type: "result", subtype: "success", is_error: false, result: text, ...extra });

switch (scenario) {
  case "ok":
    out({ type: "system", subtype: "hook_started" });
    init();
    out({ type: "assistant", message: { content: [{ type: "text", text: "listo" }] } });
    result('```json\n{"ok":true}\n```');
    break;
  case "argumentos":
    init();
    result(JSON.stringify({ args }));
    break;
  case "entorno":
    init();
    result(JSON.stringify({ keys: Object.keys(process.env).sort(), home: process.env.HOME, tmpdir: process.env.TMPDIR, cwd: process.cwd() }));
    break;
  case "herramientas":
    init({ tools: ["Read"] });
    result("{}");
    break;
  case "mcp":
    init({ mcp_servers: [{ name: "x" }] });
    break;
  case "modelo":
    init({ model: "otro-modelo" });
    break;
  case "modo":
    init({ permissionMode: "auto" });
    break;
  case "tool-use":
    init();
    out({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: {} }] } });
    break;
  case "sin-inicio":
    result('{"ok":true}');
    break;
  case "token":
    init();
    result(`el token es ${process.env.CLAUDE_CODE_OAUTH_TOKEN}`);
    break;
  case "limite":
    process.stderr.write("Claude AI usage limit reached\n");
    process.exit(1);
    break;
  case "auth":
    process.stderr.write(`Invalid API key · Please run /login (${process.env.CLAUDE_CODE_OAUTH_TOKEN})\n`);
    process.exit(1);
    break;
  case "error":
    init();
    out({ type: "result", subtype: "error_during_execution", is_error: true, result: "algo salió mal" });
    process.exit(1);
    break;
  case "no-json":
    init();
    result("no es json");
    break;
  case "colgado":
    init();
    setInterval(() => {}, 1000);
    break;
  case "resultado-y-colgado":
    init();
    result('{"ok":true}');
    setInterval(() => {}, 1000);
    break;
  case "nieto":
    // Un subproceso que hereda stdout y stderr y sigue vivo 4 s después de que este sale con el resultado.
    spawn(process.execPath, ["-e", "setTimeout(() => {}, 4000)"], { stdio: ["ignore", "inherit", "inherit"] }).unref();
    init();
    result('{"ok":true}');
    break;
  case "inicio-tarde":
    result('{"ok":true}');
    init();
    break;
  case "codigo-uno":
    init();
    result('{"ok":true}');
    process.exitCode = 1; // sin process.exit: que salga solo, con la salida ya escrita
    break;
  case "denegaciones":
    init();
    result('{"ok":true}', { permission_denials: [{ tool_name: "Read", tool_use_id: "t1", tool_input: { file_path: "/proc/self/environ" } }] });
    break;
  case "denegaciones-vacias":
    init();
    result('{"ok":true}', { permission_denials: [] });
    break;
  case "tool-result":
    init();
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "secreto" }] } });
    result("{}");
    break;
  case "server-tool-use":
    init();
    out({ type: "assistant", message: { content: [{ type: "server_tool_use", id: "t1", name: "web_search", input: { query: "x" } }] } });
    result("{}");
    break;
  case "mcp-tool-use":
    init();
    out({ type: "assistant", message: { content: [{ type: "mcp_tool_use", id: "t1", name: "leer", server_name: "x", input: {} }] } });
    result("{}");
    break;
  case "token-escapado": {
    // El token dentro de un string JSON, todo con \uXXXX: el texto no lo contiene tal cual, el JSON parseado sí.
    const escaped = [...(process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "")].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`).join("");
    init();
    result(`{"t":"${escaped}"}`);
    break;
  }
  case "imagen": {
    // Con --input-format stream-json, stdin es una línea JSON con la imagen y el texto (ADR-0009). Sin ese flag, el texto crudo.
    init();
    const at = args.indexOf("--input-format");
    if (at === -1 || args[at + 1] !== "stream-json") {
      result(JSON.stringify({ streaming: false, stdin: input }));
      break;
    }
    const lines = input.split("\n").filter(Boolean);
    const event = JSON.parse(lines[0]);
    const [image, text] = event.message.content;
    result(
      JSON.stringify({
        streaming: true,
        lines: lines.length,
        type: event.type,
        role: event.message.role,
        parent: event.parent_tool_use_id,
        blocks: event.message.content.map((block) => block.type),
        sourceType: image.source.type,
        mediaType: image.source.media_type,
        bytes: Buffer.from(image.source.data, "base64").length,
        text: text.text,
      }),
    );
    break;
  }
}
