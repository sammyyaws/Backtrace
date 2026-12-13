import type { Candle } from "./types";

/**
 * Aggregate candles into larger UTC-aligned buckets of `bucketSeconds` (SRS §3.3).
 *
 * Preserves: first open, highest high, lowest low, last close, summed volume.
 * Only real input candles are used; empty buckets are skipped, never filled.
 * Input must be sorted ascending by time.
 */
export function aggregateCandles(candles: readonly Candle[], bucketSeconds: number): Candle[] {
  if (bucketSeconds <= 0) throw new Error("bucketSeconds must be positive");

  const out: Candle[] = [];
  let current: Candle | null = null;
  let hasVolume = false;

  for (const c of candles) {
    const bucket = Math.floor(c.time / bucketSeconds) * bucketSeconds;

    if (!current || current.time !== bucket) {
      if (current) out.push(finish(current, hasVolume));
      current = { time: bucket, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume ?? 0 };
      hasVolume = c.volume !== undefined;
      continue;
    }

    current.high = Math.max(current.high, c.high);
    current.low = Math.min(current.low, c.low);
    current.close = c.close;
    if (c.volume !== undefined) {
      current.volume = (current.volume ?? 0) + c.volume;
      hasVolume = true;
    }
  }

  if (current) out.push(finish(current, hasVolume));
  return out;
}

function finish(c: Candle, hasVolume: boolean): Candle {
  if (!hasVolume) delete c.volume;
  return c;
}
