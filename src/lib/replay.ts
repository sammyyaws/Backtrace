import type { Candle } from "@/lib/market/types";

/** How many bars before the latest a replay starts from when no bar was picked. */
export const DEFAULT_REPLAY_BARS_BACK = 150;
/** Bars of history shown before a chosen replay date (context, and for indicators to warm up). */
export const REPLAY_CONTEXT_BARS = 300;

/** Index of the last bar at or before `time` (-1 if none). Candles are sorted by time. */
export function indexAtOrBefore(candles: readonly Candle[], time: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= time) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** The bars shown during a replay: everything up to and including the cursor bar. */
export function replayCandles(candles: readonly Candle[], cursor: number | null): readonly Candle[] {
  if (cursor === null) return candles;
  return candles.slice(0, indexAtOrBefore(candles, cursor) + 1);
}

/** The bar `steps` bars from the cursor (forward if positive), clamped to the data; null without data. */
export function stepCursor(candles: readonly Candle[], cursor: number | null, steps: number): number | null {
  if (candles.length === 0) return null;
  const at = cursor === null ? candles.length - 1 : Math.max(0, indexAtOrBefore(candles, cursor));
  return candles[Math.min(candles.length - 1, Math.max(0, at + steps))].time;
}

/** A sensible start: DEFAULT_REPLAY_BARS_BACK bars before the latest (or the first bar). */
export function defaultReplayStart(candles: readonly Candle[]): number | null {
  if (candles.length === 0) return null;
  return candles[Math.max(0, candles.length - 1 - DEFAULT_REPLAY_BARS_BACK)].time;
}

/** The bar a replay from `date` starts on: the last bar at or before it (else the first after it). */
export function barForDate(candles: readonly Candle[], date: number): number | null {
  if (candles.length === 0) return null;
  const i = indexAtOrBefore(candles, date);
  return candles[Math.max(0, i)].time;
}

export function atReplayEnd(candles: readonly Candle[], cursor: number | null): boolean {
  return cursor !== null && candles.length > 0 && cursor >= candles[candles.length - 1].time;
}
