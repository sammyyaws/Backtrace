import { timeframeSeconds, type Timeframe } from "../timeframes";
import type { Candle } from "../types";

export type MergeResult = "changed" | "unchanged" | "resync";

/** Open time of the bar after the one opening at `time`. */
export function nextBarTime(time: number, timeframe: Timeframe): number {
  const step = timeframeSeconds(timeframe);
  if (step !== null) return time + step;
  const d = new Date(time * 1000); // months: calendar
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
}

function same(a: Candle, b: Candle): boolean {
  return a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close && a.volume === b.volume;
}

/**
 * Put a live candle into a loaded series, in place (works on Immer drafts and plain arrays).
 *
 * - Same time as the last bar: the forming bar changed, replace it.
 * - The next bar: append it.
 * - Further ahead: bars were missed (sleeping tab, dropped connection, market reopening): "resync",
 *   meaning reload the history instead of drawing a gap that isn't real.
 * - An older bar that exists: a late correction, replace it. Older and unknown: ignore.
 */
export function mergeLiveCandle(candles: Candle[], live: Candle, timeframe: Timeframe): MergeResult {
  const last = candles.at(-1);
  if (!last) return "resync";
  if (live.time === last.time) {
    if (same(last, live)) return "unchanged";
    candles[candles.length - 1] = live;
    return "changed";
  }
  if (live.time > last.time) {
    if (live.time > nextBarTime(last.time, timeframe)) return "resync";
    candles.push(live);
    return "changed";
  }
  let lo = 0;
  let hi = candles.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = candles[mid].time;
    if (t === live.time) {
      if (same(candles[mid], live)) return "unchanged";
      candles[mid] = live;
      return "changed";
    }
    if (t < live.time) lo = mid + 1;
    else hi = mid - 1;
  }
  return "unchanged";
}

/**
 * Builds a larger timeframe's forming bar from a stream of smaller bars (used when the browser streams
 * from Binance directly: 45m from 15m, 3H from 1H, 5s from 1s). Intraday buckets are UTC-aligned, the
 * same as lib/market/aggregate.ts.
 *
 * A bar that started before we were watching is continued from the loaded history (`loadedLast`). That
 * loaded bar already contains part of the small bar we join in, so that part's volume at that moment is
 * taken out once to avoid counting it twice.
 */
export class LiveAggregator {
  private readonly seconds: number;
  private bucket: number | null = null;
  private base: Candle | null = null;
  private readonly parts = new Map<number, Candle>();

  constructor(target: Timeframe) {
    const s = timeframeSeconds(target);
    if (s === null) throw new Error(`${target} can't be built from smaller bars`);
    this.seconds = s;
  }

  push(part: Candle, loadedLast?: Candle): Candle {
    const bucket = Math.floor(part.time / this.seconds) * this.seconds;
    if (bucket !== this.bucket) {
      if (this.bucket !== null && bucket < this.bucket) return this.current(); // late part of a finished bar
      this.bucket = bucket;
      this.parts.clear();
      this.base =
        loadedLast && loadedLast.time === bucket && part.time > bucket
          ? { ...loadedLast, volume: loadedLast.volume === undefined ? undefined : loadedLast.volume - (part.volume ?? 0) }
          : null;
    }
    this.parts.set(part.time, part);
    return this.current();
  }

  private current(): Candle {
    let out: Candle | null = this.base ? { ...this.base } : null;
    const parts = [...this.parts.values()].sort((a, b) => a.time - b.time);
    for (const p of parts) {
      if (!out) {
        out = { time: this.bucket!, open: p.open, high: p.high, low: p.low, close: p.close, volume: p.volume };
        continue;
      }
      out.high = Math.max(out.high, p.high);
      out.low = Math.min(out.low, p.low);
      out.close = p.close;
      if (p.volume !== undefined) out.volume = (out.volume ?? 0) + p.volume;
    }
    return out!;
  }
}
