import type { DataReport, PABar } from "./types";

/**
 * Price Action Engine — market data normalisation and validation (Price Action SRS §3).
 *
 * Bad data must never become a price-action event, so before any detector runs:
 *   - candles with impossible prices (high < low, open/close outside the range, non-numbers) are
 *     DROPPED and reported, never "repaired" into something plausible (SRS §3.2-1/2);
 *   - candles must be in time order; out-of-order ones are dropped (SRS §3.2-3);
 *   - duplicate timestamps keep the LAST copy (the newest data for that candle) (SRS §3.2-4);
 *   - missing candles are flagged on the next candle (`gapBefore`), and detectors that need
 *     consecutive candles (FVG, patterns) skip across gaps instead of inventing them (SRS §3.2-5);
 *   - the newest candle is marked incomplete while it is still forming (SRS §3.2-6).
 */

export interface RawCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Why a candle is unusable, or null if it is fine. Allows half a tick of rounding error. */
export function candleProblem(c: RawCandle, tick: number): string | null {
  if (!finite(c.time) || !finite(c.open) || !finite(c.high) || !finite(c.low) || !finite(c.close)) return "missing or non-numeric values";
  const eps = tick / 2;
  if (c.high < c.low - eps) return "high is below low";
  if (c.open > c.high + eps || c.open < c.low - eps) return "open is outside the high–low range";
  if (c.close > c.high + eps || c.close < c.low - eps) return "close is outside the high–low range";
  return null;
}

/** Typical seconds between candles (median of recent gaps; robust to weekends). */
export function typicalInterval(times: readonly number[]): number {
  const gaps: number[] = [];
  for (let i = Math.max(1, times.length - 200); i < times.length; i++) {
    const g = times[i] - times[i - 1];
    if (g > 0) gaps.push(g);
  }
  if (!gaps.length) return 60;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

export interface NormalisedData {
  bars: PABar[];
  intervalSec: number;
  report: DataReport;
}

/**
 * Validate and normalise candles. `nowSec` decides whether the newest candle is still open:
 * it is open while its start + interval is in the future. Pass `lastComplete: true` when the source
 * knows the last candle is closed (tests, historical data).
 */
export function normalise(candles: readonly RawCandle[], tick: number, nowSec: number, opts: { lastComplete?: boolean; gapFactor?: number } = {}): NormalisedData {
  const report: DataReport = { received: candles.length, used: 0, duplicates: 0, outOfOrder: 0, invalid: 0, problems: [], gaps: 0, hasOpenCandle: false };
  const note = (msg: string) => {
    if (report.problems.length < 20) report.problems.push(msg);
  };
  const kept: RawCandle[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const problem = candleProblem(c, tick);
    if (problem) {
      report.invalid++;
      note(`candle ${i} (${c?.time}): ${problem}`);
      continue;
    }
    const last = kept[kept.length - 1];
    if (last && c.time === last.time) {
      report.duplicates++;
      kept[kept.length - 1] = c; // newest copy wins
      continue;
    }
    if (last && c.time < last.time) {
      report.outOfOrder++;
      note(`candle ${i} (${c.time}): earlier than the previous candle, dropped`);
      continue;
    }
    kept.push(c);
  }

  const intervalSec = typicalInterval(kept.map((c) => c.time));
  const gapLimit = intervalSec * (opts.gapFactor ?? 1.5);
  const bars: PABar[] = kept.map((c, i) => {
    const gapBefore = i > 0 && c.time - kept[i - 1].time > gapLimit;
    if (gapBefore) report.gaps++;
    return {
      index: i,
      time: c.time,
      open: c.open,
      high: Math.max(c.high, c.open, c.close),
      low: Math.min(c.low, c.open, c.close),
      close: c.close,
      volume: finite(c.volume) ? c.volume : NaN,
      complete: true,
      gapBefore,
    };
  });
  const last = bars[bars.length - 1];
  if (last && !opts.lastComplete && last.time + intervalSec > nowSec) {
    last.complete = false;
    report.hasOpenCandle = true;
  }
  report.used = bars.length;
  return { bars, intervalSec, report };
}

/**
 * First index where two normalised series differ (time, any price, volume or completion), or the
 * shorter length if one extends the other. Drives incremental updates (SRS §3.3, §20).
 */
export function firstDifference(a: readonly PABar[], b: readonly PABar[]): number {
  const n = Math.min(a.length, b.length);
  const same = (x: number, y: number) => x === y || (x !== x && y !== y);
  for (let i = 0; i < n; i++) {
    const p = a[i], q = b[i];
    if (p.time !== q.time || p.open !== q.open || p.high !== q.high || p.low !== q.low || p.close !== q.close || !same(p.volume, q.volume) || p.complete !== q.complete || p.gapBefore !== q.gapBefore) return i;
  }
  return n;
}
