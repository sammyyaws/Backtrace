import type { Candle } from "./types";

export type CandleIssue =
  | { kind: "invalid-ohlc"; time: number }
  | { kind: "duplicate"; time: number };

export interface ValidationResult {
  candles: Candle[];
  issues: CandleIssue[];
}

/** True when the candle has finite prices and consistent OHLC relationships (SRS §6.3). */
export function isValidCandle(c: Candle): boolean {
  const prices = [c.open, c.high, c.low, c.close];
  if (!Number.isFinite(c.time) || !prices.every(Number.isFinite)) return false;
  if (prices.some((p) => p <= 0)) return false;
  if (c.high < Math.max(c.open, c.close, c.low)) return false;
  if (c.low > Math.min(c.open, c.close, c.high)) return false;
  if (c.volume !== undefined && (!Number.isFinite(c.volume) || c.volume < 0)) return false;
  return true;
}

/**
 * Validate, sort ascending and de-duplicate candles.
 * Invalid candles are dropped (not repaired). For duplicate timestamps the last one wins.
 */
export function validateCandles(input: readonly Candle[]): ValidationResult {
  const issues: CandleIssue[] = [];
  const byTime = new Map<number, Candle>();

  for (const c of input) {
    if (!isValidCandle(c)) {
      issues.push({ kind: "invalid-ohlc", time: c.time });
      continue;
    }
    if (byTime.has(c.time)) issues.push({ kind: "duplicate", time: c.time });
    byTime.set(c.time, c);
  }

  const candles = [...byTime.values()].sort((a, b) => a.time - b.time);
  return { candles, issues };
}
