import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, PATTERN_NAMES, findPatterns, type PABar } from "../index";

/** Price Action SRS §16: every supported candlestick pattern, plus cases that must not match. */

let t = 0;
const bar = (open: number, high: number, low: number, close: number): PABar => ({ index: t, time: t++, open, high, low, close, volume: 1, complete: true, gapBefore: false });
const P = DEFAULT_CONFIG.patterns;
const find = (c: PABar, b?: PABar, a?: PABar) => findPatterns(c, b, a, P, 0.01).map((f) => f.type);

const up = bar(100, 105.2, 99.8, 105); // long bullish
const down = bar(105, 105.2, 99.8, 100); // long bearish

const CASES: [string, PABar, PABar?, PABar?][] = [
  ["Doji", bar(100, 102, 98, 100.1)],
  ["Dragonfly Doji", bar(100, 100.05, 95, 100)],
  ["Gravestone Doji", bar(100, 105, 99.95, 100)],
  ["Hammer", bar(100, 101.15, 95, 101), down],
  ["Hanging Man", bar(100, 101.15, 95, 101), up],
  ["Inverted Hammer", bar(100, 106, 99.9, 101), down],
  ["Shooting Star", bar(101, 106, 99.9, 100), up],
  ["Bullish Marubozu", bar(100, 105, 100, 105)],
  ["Bearish Marubozu", bar(105, 105, 100, 100)],
  ["Spinning Top", bar(100, 102, 98, 100.8)],
  ["Bullish Engulfing", bar(99.8, 106, 99.5, 105.5), bar(102, 102.2, 99.9, 100)],
  ["Bearish Engulfing", bar(105.2, 105.5, 99, 99.5), bar(103, 105.1, 102.9, 105)],
  ["Bullish Harami", bar(101, 103.5, 100.8, 103), down],
  ["Bearish Harami", bar(104, 104.2, 101.5, 102), up],
  ["Piercing Line", bar(99.9, 103.5, 99.5, 103.2), down],
  ["Dark Cloud Cover", bar(105.1, 105.5, 101.5, 101.8), up],
  ["Tweezer Top", bar(104, 105.2, 102, 102.5), bar(102, 105.2, 101.8, 104.5)],
  ["Tweezer Bottom", bar(100.5, 103, 99.8, 102.5), bar(102, 102.2, 99.8, 100.5)],
  ["Morning Star", bar(100.2, 104, 100, 103.5), bar(100, 100.6, 99.5, 100.3), down],
  ["Evening Star", bar(104.8, 105, 101, 101.5), bar(105, 105.5, 104.4, 104.7), up],
  ["Three White Soldiers", bar(103, 107.2, 102.9, 107), bar(101.5, 104.2, 101.4, 104), bar(100, 102.2, 99.9, 102)],
  ["Three Black Crows", bar(97, 97.1, 92.8, 93), bar(98.5, 98.6, 95.8, 96), bar(100, 100.1, 97.8, 98)],
  ["Three Inside Up", bar(103, 106, 102.8, 105.5), bar(101, 103.5, 100.8, 103), down],
  ["Three Inside Down", bar(102, 102.2, 98, 99), bar(104, 104.2, 101.5, 102), up],
  ["Three Outside Up", bar(105.5, 108, 105.4, 107.5), bar(99.8, 106, 99.5, 105.5), bar(102, 102.2, 99.9, 100)],
  ["Three Outside Down", bar(99.5, 99.6, 96, 96.5), bar(105.2, 105.5, 99, 99.5), bar(103, 105.1, 102.9, 105)],
];

describe("candlestick patterns", () => {
  it("covers every supported pattern", () => {
    expect(new Set(CASES.map((c) => c[0]))).toEqual(new Set(PATTERN_NAMES));
  });

  for (const [name, c, b, a] of CASES) {
    it(name, () => expect(find(c, b, a)).toContain(name));
  }

  it("ignores candles with no range and ordinary candles", () => {
    expect(find(bar(100, 100, 100, 100))).toEqual([]);
    expect(find(bar(100, 103, 99, 102), bar(100, 102, 99.5, 101))).toEqual([]);
  });

  it("tells hammer from hanging man only by the previous candle", () => {
    const shape = bar(100, 101.15, 95, 101);
    expect(find(shape, down)).toContain("Hammer");
    expect(find(shape, down)).not.toContain("Hanging Man");
    expect(find(shape)).not.toContain("Hammer"); // no previous candle: no context, no call
  });

  it("a small bullish candle after a bearish one is not an engulfing", () => {
    expect(find(bar(100, 101, 99.8, 100.8), bar(101, 101.2, 99.9, 100))).not.toContain("Bullish Engulfing");
  });
});
