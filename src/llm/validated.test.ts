import { describe, expect, it } from "vitest";
import { z } from "zod";
import { InvalidLlmResponseError, type LlmProvider, type LlmRequest } from "@/llm/provider";
import { callValidated } from "@/llm/validated";

const schema = z.object({ n: z.number().int() });

function scripted(...answers: unknown[]): LlmProvider & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  return {
    name: "scripted",
    requests,
    async complete(request) {
      requests.push(request);
      return answers.shift();
    },
  };
}

describe("callValidated", () => {
  it("si la primera respuesta no valida, reintenta una vez pasándole el error", async () => {
    const provider = scripted({ n: "x" }, { n: 3 });
    expect(await callValidated(provider, "sistema", "mensaje", {}, schema)).toEqual({ n: 3 });
    expect(provider.requests[1].user).toMatch(/^mensaje\n\nTu respuesta anterior no validó: n: /);
  });

  it("check suma controles que zod no puede hacer; si fallan dos veces, InvalidLlmResponseError", async () => {
    const provider = scripted({ n: 7 }, { n: 7 });
    const odd = (value: { n: number }) => (value.n % 2 === 1 ? `el ${value.n} es impar` : null);
    await expect(callValidated(provider, "sistema", "mensaje", {}, schema, odd)).rejects.toThrow(InvalidLlmResponseError);
    expect(provider.requests[1].user).toContain("el 7 es impar");
  });
});
