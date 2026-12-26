import { describe, expect, it } from "vitest";
import { remainingKcal } from "@/ui/remaining";

describe("remainingKcal", () => {
  it("resta lo comido de la meta, redondeando cada uno como se muestra", () => {
    expect(remainingKcal(2207, 771.4)).toEqual({ over: false, kcal: 1436 });
    expect(remainingKcal(2000, 2000)).toEqual({ over: false, kcal: 0 });
  });

  it("si se pasó, lo marca y da el exceso en positivo", () => {
    expect(remainingKcal(2000, 2150.6)).toEqual({ over: true, kcal: 151 });
  });
});
