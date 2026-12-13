/**
 * Timeframe definitions (SRS §3.3).
 * Note the case: "1m" is one minute, "1M" is one month.
 */

export const TIMEFRAMES = [
  "1s", "5s", "15s", "30s",
  "1m", "3m", "5m", "15m", "30m", "45m",
  "1H", "2H", "3H", "4H",
  "1D", "1W", "1M",
] as const;

export type Timeframe = (typeof TIMEFRAMES)[number];

export const TIMEFRAME_GROUPS: { label: string; items: Timeframe[] }[] = [
  { label: "Seconds", items: ["1s", "5s", "15s", "30s"] },
  { label: "Minutes", items: ["1m", "3m", "5m", "15m", "30m", "45m"] },
  { label: "Hours", items: ["1H", "2H", "3H", "4H"] },
  { label: "Days", items: ["1D", "1W", "1M"] },
];

/** Fixed length in seconds; null for calendar-based timeframes (months). */
export function timeframeSeconds(tf: Timeframe): number | null {
  const unit = tf.slice(-1);
  const n = Number(tf.slice(0, -1));
  switch (unit) {
    case "s": return n;
    case "m": return n * 60;
    case "H": return n * 3600;
    case "D": return n * 86_400;
    case "W": return n * 604_800;
    default: return null; // "M" month
  }
}

export function isTimeframe(value: string): value is Timeframe {
  return (TIMEFRAMES as readonly string[]).includes(value);
}

export interface FetchPlan {
  /** Timeframe to request from the provider. */
  source: Timeframe;
  /** How many source candles make one target candle (1 = native). */
  factor: number;
}

/**
 * Decide how to obtain `target` from a provider that natively serves `native`.
 * Prefers native data; otherwise aggregates from the largest native timeframe
 * that divides the target evenly. Returns null when the timeframe can't be served
 * (we never manufacture missing lower-timeframe data).
 */
export function planTimeframe(target: Timeframe, native: readonly Timeframe[]): FetchPlan | null {
  if (native.includes(target)) return { source: target, factor: 1 };

  const targetSec = timeframeSeconds(target);
  if (targetSec === null) return null;

  let best: FetchPlan | null = null;
  for (const tf of native) {
    const sec = timeframeSeconds(tf);
    if (sec === null || sec >= targetSec || targetSec % sec !== 0) continue;
    if (!best || sec > (timeframeSeconds(best.source) ?? 0)) {
      best = { source: tf, factor: targetSec / sec };
    }
  }
  return best;
}
