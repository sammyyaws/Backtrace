import type { MarketData } from "./types";

/**
 * Time <-> bar-index mapping that also works OUTSIDE the loaded candles.
 *
 * Chart libraries only know the x position of times that have a candle. Drawings need
 * more: a ray runs into the future, a projection starts after the last bar, a drawing made
 * on 1H must stay put on 1D. So time is converted to a fractional "logical index":
 *   - inside the data: linear interpolation between neighbouring candles
 *   - before/after the data: extrapolated using the typical candle interval
 * The chart adapter converts logical index <-> pixels with the chart library.
 */
export class TimeAxis {
  readonly times: Float64Array;
  /** Typical seconds between candles (median of recent gaps). */
  readonly interval: number;

  constructor(times: ArrayLike<number>) {
    this.times = Float64Array.from(times);
    this.interval = TimeAxis.typicalInterval(this.times);
  }

  private static typicalInterval(t: Float64Array): number {
    if (t.length < 2) return 60;
    const gaps: number[] = [];
    for (let i = Math.max(1, t.length - 60); i < t.length; i++) {
      const g = t[i] - t[i - 1];
      if (g > 0) gaps.push(g);
    }
    if (gaps.length === 0) return 60;
    gaps.sort((a, b) => a - b);
    return gaps[Math.floor(gaps.length / 2)];
  }

  /** Index of the first time >= value (length if none). */
  lowerBound(value: number): number {
    let lo = 0, hi = this.times.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.times[m] < value) lo = m + 1;
      else hi = m;
    }
    return lo;
  }

  toLogical(time: number): number {
    const n = this.times.length;
    if (n === 0) return 0;
    if (time <= this.times[0]) return (time - this.times[0]) / this.interval;
    if (time >= this.times[n - 1]) return n - 1 + (time - this.times[n - 1]) / this.interval;
    const hi = this.lowerBound(time);
    const lo = hi - 1;
    const span = this.times[hi] - this.times[lo];
    return span === 0 ? lo : lo + (time - this.times[lo]) / span;
  }

  toTime(logical: number): number {
    const n = this.times.length;
    if (n === 0) return 0;
    if (logical <= 0) return this.times[0] + logical * this.interval;
    if (logical >= n - 1) return this.times[n - 1] + (logical - (n - 1)) * this.interval;
    const lo = Math.floor(logical);
    const frac = logical - lo;
    return this.times[lo] + (this.times[lo + 1] - this.times[lo]) * frac;
  }
}

/** Candle columns as typed arrays, so tools can scan them quickly. */
export class SeriesData implements MarketData {
  readonly count: number;
  readonly times: Float64Array;
  readonly open: Float64Array;
  readonly high: Float64Array;
  readonly low: Float64Array;
  readonly close: Float64Array;
  readonly axis: TimeAxis;

  constructor(candles: readonly { time: number; open: number; high: number; low: number; close: number }[] = []) {
    this.count = candles.length;
    this.times = new Float64Array(this.count);
    this.open = new Float64Array(this.count);
    this.high = new Float64Array(this.count);
    this.low = new Float64Array(this.count);
    this.close = new Float64Array(this.count);
    candles.forEach((c, i) => {
      this.times[i] = c.time;
      this.open[i] = c.open;
      this.high[i] = c.high;
      this.low[i] = c.low;
      this.close[i] = c.close;
    });
    this.axis = new TimeAxis(this.times);
  }

  lowerBound(t: number): number {
    return this.axis.lowerBound(t);
  }
}

export const EMPTY_DATA = new SeriesData();
