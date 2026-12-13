import { describe, expect, it, vi } from "vitest";
import type { IChartApi } from "lightweight-charts";
import { CHART_PALETTES } from "@/config/theme";
import { CHART_TYPES, getChartType, isChartTypeId } from ".";

/** Minimal stand-in for the chart: records what each type sends to its series. */
function fakeChart() {
  const setData = vi.fn();
  const chart = { addSeries: vi.fn(() => ({ setData })) } as unknown as IChartApi;
  return { chart, setData };
}

const candles = [
  { time: 0, open: 10, high: 12, low: 9, close: 11 },
  { time: 60, open: 11, high: 13, low: 10, close: 12 },
];
const ctx = { palette: CHART_PALETTES.dark, priceFormat: { type: "price" as const, precision: 2, minMove: 0.01 } };

describe("chart type registry", () => {
  it("has unique ids", () => {
    const ids = CHART_TYPES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(CHART_TYPES.map((t) => [t.id, t] as const))("%s mounts and accepts candles", (_id, type) => {
    const { chart, setData } = fakeChart();
    const mounted = type.mount(chart, ctx);
    mounted.setCandles(candles);
    const data = setData.mock.calls[0][0] as { time: number }[];
    expect(data).toHaveLength(candles.length);
    expect(data.map((d) => d.time)).toEqual([0, 60]);
  });

  it("falls back to candlesticks for unknown ids", () => {
    expect(isChartTypeId("renko")).toBe(false);
    expect(getChartType("renko").id).toBe("candlestick");
  });
});
