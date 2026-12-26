import { describe, expect, it } from "vitest";
import { LABEL_MAX_BYTES, LABEL_TARGET_BYTES } from "@/lib/label-limits";
import { encodeWithin, fitWithin, LabelPhotoProblem } from "@/ui/jpeg-photo";

describe("fitWithin", () => {
  it("achica al lado mayor de 1600 px sin deformar, y no agranda", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("una imagen sin tamaño es un problema para mostrar", () => {
    expect(() => fitWithin(0, 100)).toThrow(LabelPhotoProblem);
  });
});

describe("encodeWithin", () => {
  const blob = (size: number) => new Blob([new Uint8Array(size)]);

  it("se queda con la primera calidad que entra en el objetivo", async () => {
    const asked: number[] = [];
    const photo = await encodeWithin(async (quality) => {
      asked.push(quality);
      return blob(quality > 0.8 ? LABEL_TARGET_BYTES + 1 : 1000);
    });
    expect(asked).toEqual([0.85, 0.75]);
    expect(photo.size).toBe(1000);
  });

  it("si ninguna entra en el objetivo, vale la última si no pasa el tope; si lo pasa, avisa", async () => {
    expect((await encodeWithin(async () => blob(LABEL_TARGET_BYTES + 1))).size).toBe(LABEL_TARGET_BYTES + 1);
    await expect(encodeWithin(async () => blob(LABEL_MAX_BYTES + 1))).rejects.toThrow(LabelPhotoProblem);
  });
});
