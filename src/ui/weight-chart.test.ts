import { describe, expect, it } from "vitest";
import { weightChart } from "@/ui/weight-chart";

describe("weightChart", () => {
  it("sin al menos dos registros no hay gráfico", () => {
    expect(weightChart([], "2026-11-01", "2026-11-30")).toBeNull();
    expect(weightChart([{ date: "2026-11-30", kg: 82, avg7: 82 }], "2026-11-01", "2026-11-30")).toBeNull();
  });

  it("ubica los registros por fecha y la media como línea", () => {
    const chart = weightChart(
      [
        { date: "2026-11-01", kg: 83, avg7: 83 },
        { date: "2026-11-15", kg: 82.4, avg7: 82.7 },
        { date: "2026-11-30", kg: 82, avg7: 82.5 },
      ],
      "2026-11-01",
      "2026-11-30",
    );
    expect(chart).toEqual({
      width: 320,
      height: 160,
      plotLeft: 34,
      plotRight: 312,
      minKg: 81.5,
      maxKg: 83.5,
      dots: [
        { x: 34, y: 43.5 },
        { x: 168.2, y: 81.3 },
        { x: 312, y: 106.5 },
      ],
      avgPath: "M34 43.5 L168.2 62.4 L312 75",
      last: { x: 312, y: 75 },
      yTicks: [
        { kg: 83.5, y: 12 },
        { kg: 81.5, y: 138 },
      ],
      xLabels: [
        { date: "2026-11-01", x: 34 },
        { date: "2026-11-30", x: 312 },
      ],
    });
  });

  it("con poca variación, el eje mide 2 kg centrados", () => {
    const chart = weightChart(
      [
        { date: "2026-11-29", kg: 82.4, avg7: 82.4 },
        { date: "2026-11-30", kg: 82.5, avg7: 82.5 },
      ],
      "2026-11-01",
      "2026-11-30",
    );
    expect(chart?.minKg).toBe(81.5);
    expect(chart?.maxKg).toBe(83.5);
  });
});
