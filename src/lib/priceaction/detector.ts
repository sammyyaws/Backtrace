import type { MarketCalendar, PriceActionConfig } from "./config";
import { initialHistory, setStatus, type Refusal } from "./lifecycle";
import { addObject, liveObjects, type StoreData } from "./store";
import type { Direction, PABar, PAKind, PAObject, PAStatus } from "./types";

/**
 * Price Action Engine — what every detector gets (Layer 1 contract).
 *
 * A detector is a plain module:
 *   init(cfg)            -> its own state (PLAIN data, copied for checkpoints)
 *   onBar(state, bar, c) -> handle ONE completed candle (or, in the preview pass, the forming one)
 *   preview?(state, c)   -> optional: add "developing" objects after the last candle (swing candidates)
 *
 * Detectors never see future candles: `c.recent(k)` only returns candles already processed.
 * They talk to each other only through `c.bus` (swings confirmed on this candle, structure breaks on
 * this candle), and they run in a fixed order, so results are deterministic (SRS §1.2, §27).
 */

export interface SwingSignal {
  obj: PAObject;
  scope: "internal" | "external";
  side: "high" | "low";
}

export interface BreakSignal {
  obj: PAObject;
  kind: "bos" | "choch" | "unclassified";
  direction: "bullish" | "bearish";
  scope: "internal" | "external";
  /** Index of the broken swing candle. */
  levelIndex: number;
}

/** Signals produced on the current candle, cleared before the next one. */
export interface Bus {
  swings: SwingSignal[];
  breaks: BreakSignal[];
}

export interface StepContext {
  cfg: PriceActionConfig;
  store: StoreData;
  bus: Bus;
  symbol: string;
  timeframe: string;
  intervalSec: number;
  tick: number;
  calendar: MarketCalendar;
  /** Average (high − low) of the candles BEFORE the current one (NaN until there are enough). */
  avgRange: number;
  /** True while processing the still-forming candle: anything created is "developing". */
  developing: boolean;
  /** Candle `ago` steps back (0 = current). Undefined if not available. */
  recent(ago: number): PABar | undefined;
  /** Status-change refusals (diagnostics). */
  refusals: Refusal[];
}

/** Tick-aware comparisons (SRS §3.4): differences smaller than half a tick count as equal. */
export const above = (a: number, b: number, tick: number) => a - b > tick / 2;
export const below = (a: number, b: number, tick: number) => b - a > tick / 2;
/** Within a relative tolerance of each other (never tighter than half a tick). */
export const near = (a: number, b: number, tol: number, tick: number) => Math.abs(a - b) <= Math.max(tick / 2, tol * Math.abs(b));

export interface NewObject {
  id: string;
  kind: PAKind;
  type: string;
  direction: Direction;
  created: PABar;
  confirmed: PABar;
  price: number;
  upper?: number;
  lower?: number;
  sources?: PABar[];
  status: PAStatus;
  meta?: PAObject["meta"];
}

/** Build and store a detection with the common fields filled in. Returns null for duplicates. */
export function emit(c: StepContext, o: NewObject): PAObject | null {
  const obj: PAObject = {
    id: o.id,
    kind: o.kind,
    type: o.type,
    direction: o.direction,
    symbol: c.symbol,
    timeframe: c.timeframe,
    createdIndex: o.created.index,
    createdTime: o.created.time,
    confirmedIndex: o.confirmed.index,
    confirmedTime: o.confirmed.time,
    price: o.price,
    upper: o.upper,
    lower: o.lower,
    sources: (o.sources ?? [o.created]).map((b) => ({ index: b.index, time: b.time })),
    status: o.status,
    history: initialHistory(o.status, o.confirmed),
    meta: o.meta ?? {},
    developing: c.developing || undefined,
  };
  return addObject(c.store, obj) ? obj : null;
}

/** Change status through Layer 3 (records history, refuses illegal moves). */
export const transition = (c: StepContext, obj: PAObject, to: PAStatus, bar: PABar) => setStatus(c.store, obj, to, bar, c.refusals);

export const live = (c: StepContext, kind: PAKind) => liveObjects(c.store, kind);

export interface Detector<S = unknown> {
  id: string;
  name: string;
  init(cfg: PriceActionConfig): S;
  onBar(state: S, bar: PABar, c: StepContext): void;
  preview?(state: S, c: StepContext): void;
}

export const defineDetector = <S>(d: Detector<S>): Detector<S> => d;
