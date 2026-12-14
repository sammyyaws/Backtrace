/**
 * Price Action Engine — shared types (Price Action SRS §2, §17).
 *
 *   Market data → normalise (data.ts) → Layer 1 detectors (detectors/*) → Layer 2 store (store.ts)
 *   → Layer 3 lifecycle (lifecycle.ts) → Layer 4 renderer (components/chart/priceaction)
 *
 * Every detection is a `PAObject` with the same shape (SRS §17.2), so the renderer, the panel, the
 * debug inspector and a future backtester read them the same way.
 *
 * Conventions:
 *   - Times are UTC seconds. `index` is the bar's position in the normalised series.
 *   - Detectors only see completed candles, one at a time, in order (no lookahead, SRS §19).
 *   - Ids are built from candle TIMES, not indices, so they are stable across recalculation; a
 *     recalculation can then report exactly which detections changed (SRS §19.3).
 */

/** One candle after validation (SRS §3.1). */
export interface PABar {
  index: number;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** False for the candle that is still forming. */
  complete: boolean;
  /** Candles are missing between this one and the previous one (weekend, outage). */
  gapBefore: boolean;
}

export type Direction = "bullish" | "bearish" | "neutral";

/** Every kind of object the engine produces. */
export type PAKind =
  | "swing"
  | "structure"
  | "bos"
  | "choch"
  | "liquidity"
  | "sweep"
  | "fvg"
  | "orderblock"
  | "zone"
  | "sr"
  | "level"
  | "session"
  | "session-event"
  | "pattern";

/** Lifecycle states (SRS §17.3). Not every kind uses every state. */
export type PAStatus =
  | "candidate"
  | "developing"
  | "confirmed"
  | "active"
  | "tested"
  | "partially-mitigated"
  | "mitigated"
  | "swept"
  | "broken"
  | "invalidated"
  | "completed"
  | "archived";

export interface StatusChange {
  status: PAStatus;
  /** Bar index and time of the candle that caused the change. */
  index: number;
  time: number;
}

/** A detection (SRS §17.2). */
export interface PAObject {
  id: string;
  kind: PAKind;
  /** Sub-type, e.g. "HH", "EQH", "PDH", "london", "bullish-engulfing", "internal". */
  type: string;
  direction: Direction;
  symbol: string;
  timeframe: string;
  /** The candle the object refers to (e.g. the swing candle, the first FVG candle). */
  createdIndex: number;
  createdTime: number;
  /** The completed candle that confirmed it (e.g. 3 candles after a swing). */
  confirmedIndex: number;
  confirmedTime: number;
  /** Main price (a level, a swing price, a sweep price). */
  price: number;
  /** Zone boundaries, where the object is a zone. */
  upper?: number;
  lower?: number;
  /** Candles involved, as indices and times (SRS §17.2 source candle references). */
  sources: { index: number; time: number }[];
  status: PAStatus;
  history: StatusChange[];
  /** Where the object stops being drawn (mitigated, broken, period ended). Absent = still running. */
  endIndex?: number;
  endTime?: number;
  /** Detector-specific details, shown by the object inspector. */
  meta: Record<string, string | number | boolean | string[]>;
  /** Produced from the still-forming candle: may change or disappear (SRS §19.2). */
  developing?: boolean;
}

/** Diagnostics about the input data (SRS §3.2), shown in the panel and the inspector. */
export interface DataReport {
  received: number;
  used: number;
  duplicates: number;
  outOfOrder: number;
  invalid: number;
  /** First few problems, for debugging: "bar 12 (time): high < low". */
  problems: string[];
  gaps: number;
  hasOpenCandle: boolean;
}
