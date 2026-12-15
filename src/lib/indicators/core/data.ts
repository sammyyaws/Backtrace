import type { Bar, MarketSeries } from "./types";

/**
 * Indicator Engine — market data adapter (SRS §9.1).
 *
 * Converts the app's candle objects into column arrays, finds what changed between two versions of
 * the data (so the calculator can update incrementally), and aligns a second instrument to the
 * chart's bars for comparison indicators.
 */

/** The candle shape used across SaysTicks (lib/market/types.ts). Volume is optional. */
export interface CandleLike {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** A finite number or NaN (never Infinity, never undefined). */
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : NaN);

/**
 * Build a MarketSeries from candles. Invalid numbers become NaN rather than throwing, so one bad
 * candle can't take down every indicator (SRS §18 "handle missing OHLCV values").
 * Candles must already be sorted by time (the market service validates that).
 */
export function toMarketSeries(candles: readonly CandleLike[], compare?: Float64Array): MarketSeries {
  const n = candles.length;
  const time = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    time[i] = num(c.time);
    open[i] = num(c.open);
    high[i] = num(c.high);
    low[i] = num(c.low);
    close[i] = num(c.close);
    volume[i] = num(c.volume);
  }
  return { length: n, time, open, high, low, close, volume, compare };
}

/** Empty dataset (before candles load). */
export const EMPTY_SERIES: MarketSeries = toMarketSeries([]);

/** NaN-aware equality: two missing values are "the same". */
const same = (a: number, b: number) => a === b || (a !== a && b !== b);

/**
 * First bar index where `b` differs from `a` (time or any value), or `a.length` if `b` only adds
 * bars at the end, or min(length) if one is a prefix of the other.
 *
 * Examples (old length 100):
 *   - a new candle appended                 -> 100  (append: continue from saved state)
 *   - the last candle's close changed       -> 99   (update-last: redo the open bar only)
 *   - an old candle corrected at index 40   -> 40   (recalculate from the checkpoint before 40)
 */
export function firstDifference(a: MarketSeries, b: MarketSeries): number {
  const n = Math.min(a.length, b.length);
  // A linear scan over typed arrays: ~1000 bars take microseconds, and it is the only way to be sure
  // older candles weren't corrected (SRS §9.3 "invalidate and recalculate affected values").
  for (let i = 0; i < n; i++) {
    if (
      !same(a.time[i], b.time[i]) ||
      !same(a.open[i], b.open[i]) ||
      !same(a.high[i], b.high[i]) ||
      !same(a.low[i], b.low[i]) ||
      !same(a.close[i], b.close[i]) ||
      !same(a.volume[i], b.volume[i]) ||
      !same(a.compare ? a.compare[i] : NaN, b.compare ? b.compare[i] : NaN)
    ) {
      return i;
    }
  }
  return n;
}

/** Fill a reusable Bar object for index i (avoids allocating one object per bar per indicator). */
export function readBar(s: MarketSeries, i: number, bar: Bar): Bar {
  bar.index = i;
  bar.time = s.time[i];
  bar.open = s.open[i];
  bar.high = s.high[i];
  bar.low = s.low[i];
  bar.close = s.close[i];
  bar.volume = s.volume[i];
  bar.compare = s.compare ? s.compare[i] : NaN;
  return bar;
}

export const newBar = (): Bar => ({ index: 0, time: NaN, open: NaN, high: NaN, low: NaN, close: NaN, volume: NaN, compare: NaN });

/**
 * Align another instrument's closes to the chart's bar times. Bars the other instrument doesn't
 * have become NaN (a gap), never a copied neighbour value, so comparisons aren't faked.
 */
export function alignCloses(times: Float64Array, other: readonly CandleLike[]): Float64Array {
  const byTime = new Map<number, number>();
  for (const c of other) byTime.set(c.time, num(c.close));
  const out = new Float64Array(times.length);
  for (let i = 0; i < times.length; i++) out[i] = byTime.get(times[i]) ?? NaN;
  return out;
}

/** Typical seconds between bars: the median of the gaps (robust to weekend or session gaps). */
export function typicalInterval(time: Float64Array): number {
  const gaps: number[] = [];
  for (let i = Math.max(1, time.length - 200); i < time.length; i++) {
    const g = time[i] - time[i - 1];
    if (g > 0 && Number.isFinite(g)) gaps.push(g);
  }
  if (gaps.length === 0) return 60;
  gaps.sort((x, y) => x - y);
  return gaps[Math.floor(gaps.length / 2)];
}
