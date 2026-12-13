import { describe, expect, it } from "vitest";
import { aggregateCandles } from "./aggregate";
import { toHeikinAshi } from "./heikinAshi";
import { planTimeframe, timeframeSeconds, type Timeframe } from "./timeframes";
import { isValidCandle, validateCandles } from "./validate";
import type { Candle } from "./types";

const c = (time: number, open: number, high: number, low: number, close: number, volume?: number): Candle => ({
  time, open, high, low, close, ...(volume !== undefined && { volume }),
});

describe("timeframeSeconds", () => {
  it("distinguishes minutes from months", () => {
    expect(timeframeSeconds("1m")).toBe(60);
    expect(timeframeSeconds("1M")).toBeNull();
    expect(timeframeSeconds("4H")).toBe(14_400);
    expect(timeframeSeconds("1W")).toBe(604_800);
  });
});

describe("planTimeframe", () => {
  const native: Timeframe[] = ["1s", "1m", "15m", "1H", "1D", "1M"];

  it("uses native data when available", () => {
    expect(planTimeframe("15m", native)).toEqual({ source: "15m", factor: 1 });
  });
  it("aggregates from the largest dividing native timeframe", () => {
    expect(planTimeframe("45m", native)).toEqual({ source: "15m", factor: 3 });
    expect(planTimeframe("3H", native)).toEqual({ source: "1H", factor: 3 });
    expect(planTimeframe("30s", native)).toEqual({ source: "1s", factor: 30 });
  });
  it("returns null when it cannot be served", () => {
    expect(planTimeframe("1W", ["1M"])).toBeNull();
    expect(planTimeframe("1s", ["1m"])).toBeNull();
  });
});

describe("aggregateCandles", () => {
  it("keeps first open, highest high, lowest low, last close and sums volume", () => {
    const input = [c(0, 10, 12, 9, 11, 1), c(60, 11, 15, 10, 14, 2), c(120, 14, 14, 8, 9, 3), c(180, 9, 10, 7, 8, 4)];
    expect(aggregateCandles(input, 180)).toEqual([c(0, 10, 15, 8, 9, 6), c(180, 9, 10, 7, 8, 4)]);
  });
  it("does not invent candles for gaps", () => {
    const out = aggregateCandles([c(0, 1, 2, 1, 2), c(600, 2, 3, 2, 3)], 180);
    expect(out.map((x) => x.time)).toEqual([0, 540]);
  });
  it("omits volume when the source has none", () => {
    expect(aggregateCandles([c(0, 1, 2, 1, 2)], 60)[0]).not.toHaveProperty("volume");
  });
});

describe("validateCandles", () => {
  it("rejects inconsistent OHLC", () => {
    expect(isValidCandle(c(0, 10, 9, 8, 9.5))).toBe(false); // high < open
    expect(isValidCandle(c(0, 10, 11, 10.5, 10.6))).toBe(false); // low > open
    expect(isValidCandle(c(0, 10, 11, 9, 10))).toBe(true);
  });
  it("sorts, removes duplicates and reports issues", () => {
    const { candles, issues } = validateCandles([c(120, 1, 2, 1, 2), c(60, 1, 2, 1, 2), c(60, 1, 3, 1, 3), c(0, 5, 1, 1, 1)]);
    expect(candles.map((x) => x.time)).toEqual([60, 120]);
    expect(candles[0].high).toBe(3);
    expect(issues).toEqual([{ kind: "duplicate", time: 60 }, { kind: "invalid-ohlc", time: 0 }]);
  });
});

describe("toHeikinAshi", () => {
  it("computes HA open/close from previous HA candle", () => {
    const [a, b] = toHeikinAshi([c(0, 10, 12, 8, 11), c(60, 11, 13, 10, 12)]);
    expect(a.close).toBe(10.25);
    expect(a.open).toBe(10.5);
    expect(b.open).toBe((10.5 + 10.25) / 2);
    expect(b.close).toBe(11.5);
    expect(b.high).toBe(13);
    expect(b.low).toBe(10);
  });
});
