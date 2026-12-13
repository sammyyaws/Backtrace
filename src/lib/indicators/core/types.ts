/**
 * Indicator Engine — core types (Indicator Engine SRS §9, §11).
 *
 * The engine has three layers (SRS §25), and these types are the contracts between them:
 *
 *   Layer 1  Calculation  (src/lib/indicators/core + calculations)
 *            IndicatorDefinition.init/next turn OHLCV bars into numbers. No React, no chart library.
 *   Layer 2  Management   (src/lib/indicators/configuration + src/store/slices/indicatorsSlice.ts)
 *            IndicatorInstance: which indicators are on the chart, their params, styles and panes.
 *            Contains no maths.
 *   Layer 3  Rendering    (src/components/chart/indicators)
 *            Turns CalculationResult into Lightweight Charts series. Never calculates values.
 *
 * Conventions used everywhere in the engine:
 *   - Times are UTC seconds (same as the rest of Backtrace).
 *   - "No value" is NaN. Warm-up bars, missing inputs and undefined maths (x / 0) all produce NaN,
 *     and the renderer draws NaN as a gap, never as a misleading connection (SRS §12.2).
 *   - Calculations are CAUSAL: `next()` only ever sees the current bar and its own state from earlier
 *     bars. That is what makes replay correct and guarantees no future data leaks (SRS §14).
 */

/* ------------------------------------------------------------------------------------------------
 * Market data (input)
 * --------------------------------------------------------------------------------------------- */

/**
 * Column-oriented OHLCV data (typed arrays are compact and fast to scan).
 * Missing values are NaN (e.g. a provider that has no volume).
 */
export interface MarketSeries {
  readonly length: number;
  readonly time: Float64Array;
  readonly open: Float64Array;
  readonly high: Float64Array;
  readonly low: Float64Array;
  readonly close: Float64Array;
  readonly volume: Float64Array;
  /**
   * Close of a second instrument aligned bar-by-bar to `time` (NaN where it has no bar).
   * Only present for indicators that compare two instruments (Correlation, Beta).
   */
  readonly compare?: Float64Array;
}

/** One bar as an indicator's `next()` sees it. The object is reused between calls: don't keep it. */
export interface Bar {
  /** Bar index in the series (0 = oldest loaded bar). */
  index: number;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** Aligned close of the compare instrument (NaN when unavailable). */
  compare: number;
}

/** Facts about the dataset that some indicators need (period resets, annualisation). */
export interface CalcContext {
  /** Typical seconds between bars (the chart timeframe). */
  intervalSec: number;
}

/* ------------------------------------------------------------------------------------------------
 * Parameters (inputs the user can change)
 * --------------------------------------------------------------------------------------------- */

/** Price sources (SRS §5.1). */
export const SOURCES = ["open", "high", "low", "close", "hl2", "hlc3", "ohlc4", "hlcc4"] as const;
export type Source = (typeof SOURCES)[number];

/** Moving-average methods shared by every indicator that offers an "MA type" input. */
export const MA_TYPES = ["sma", "ema", "wma", "rma", "vwma", "dema", "tema", "hma"] as const;
export type MaType = (typeof MA_TYPES)[number];

interface ParamBase {
  key: string;
  label: string;
  /** Short help shown under the input in the settings dialog. */
  help?: string;
  /** Include this value in the legend label, e.g. "EMA 20 close". Default: true for int/number/source. */
  inLabel?: boolean;
}
export interface IntParam extends ParamBase { type: "int"; default: number; min: number; max: number }
export interface NumberParam extends ParamBase { type: "number"; default: number; min: number; max: number; step?: number }
export interface SourceParam extends ParamBase { type: "source"; default: Source }
export interface SelectParam extends ParamBase { type: "select"; default: string; options: { value: string; label: string }[] }
export interface BoolParam extends ParamBase { type: "bool"; default: boolean }
/** An instrument id (Correlation / Beta compare symbol). */
export interface InstrumentParam extends ParamBase { type: "instrument"; default: string }

export type ParamDef = IntParam | NumberParam | SourceParam | SelectParam | BoolParam | InstrumentParam;
export type ParamValue = number | string | boolean;
export type Params = Record<string, ParamValue>;

/* ------------------------------------------------------------------------------------------------
 * Outputs (what an indicator produces) and how they are drawn by default
 * --------------------------------------------------------------------------------------------- */

/** How an output series is drawn. Users can switch between plot types in the style tab. */
export const PLOT_TYPES = ["line", "step", "circles", "area", "baseline", "histogram"] as const;
export type PlotType = (typeof PLOT_TYPES)[number];

/** How values are formatted in the legend and on the price scale. */
export type ValueFormat = "price" | "number" | "percent" | "volume";

export interface OutputDef {
  /** Stable key, used in saved styles. Never rename a key once released. */
  key: string;
  label: string;
  plot: PlotType;
  color: string;
  /**
   * Extra named colours the calculation can pick per bar with `w.color()`, e.g. a volume bar is
   * "up" or "down". Index 0 is the output's main `color`; these follow from index 1.
   */
  palette?: { key: string; label: string; color: string }[];
  lineWidth?: number;
  /** Default transparency 0..1 (e.g. volume columns are drawn half transparent). */
  opacity?: number;
  /** Hidden by default (user can show it), e.g. VWAP bands. */
  hidden?: boolean;
  /**
   * Shift the drawn series by this many bars (+ = into the future, - = into the past).
   * Ichimoku spans and any "Offset" input use this. The VALUES stay causal; only where they are
   * drawn moves. A negative offset means a past bar shows a later value: those outputs set
   * `displacedIntoPast` so the UI can say so (SRS §14.2).
   */
  offset?: (p: Params) => number;
  /** True when this output is drawn shifted back in time (shows later values at earlier bars). */
  displacedIntoPast?: boolean;
  /**
   * The series restarts at period boundaries (VWAP, pivots). The calculation marks the first bar of
   * each segment with `w.breakAt()`, and the renderer draws segments without joining lines.
   */
  segmented?: boolean;
  /** Leave out of the price-scale autoscale (pivot levels far from price would squash candles). */
  noAutoscale?: boolean;
  format?: ValueFormat;
}

/** A horizontal reference line, e.g. RSI 70 / 30 (values usually come from params). */
export interface LevelDef {
  key: string;
  label: string;
  value: (p: Params) => number;
  color: string;
}

/** A filled area between two outputs or two levels, e.g. Bollinger fill, RSI 30–70 background. */
export interface FillDef {
  key: string;
  label: string;
  /** Output key or { level: key }. */
  upper: string | { level: string };
  lower: string | { level: string };
  color: string;
  /** If set, segments where upper < lower use this colour instead (Ichimoku cloud). */
  colorBelow?: string;
  opacity: number;
}

/* ------------------------------------------------------------------------------------------------
 * The definition every indicator implements (SRS §11)
 * --------------------------------------------------------------------------------------------- */

export type IndicatorCategory = "trend" | "momentum" | "volatility" | "volume" | "pivots" | "statistical";
export type Placement = "overlay" | "pane";

/**
 * Write side of a calculation step. The calculator gives one to `next()`; the indicator calls
 * `set` for each output it has a value for this bar (anything not set stays NaN).
 */
export interface OutputWriter {
  /** Value of output number `k` (index into `outputs`) for the current bar. */
  set(k: number, value: number): void;
  /** Palette colour for output `k` on this bar: 0 = main colour, 1.. = `palette` entries. */
  color(k: number, paletteIndex: number): void;
  /** This bar starts a new segment of a `segmented` output (no line joins it to the previous bar). */
  breakAt(k: number): void;
}

/**
 * An indicator. `S` is its calculation state: a PLAIN object (numbers, arrays, nested plain objects)
 * so the engine can copy it with structuredClone for checkpoints, replay and live updates.
 */
export interface IndicatorDefinition<S = unknown> {
  /** Unique type id stored in saved workspaces. Never change it once released. */
  id: string;
  name: string;
  /** Legend prefix, e.g. "EMA". */
  shortName: string;
  category: IndicatorCategory;
  /** Also list under these categories in the library (e.g. Linear Regression is trend AND statistical). */
  alsoIn?: IndicatorCategory[];
  /** Extra search words (partial names and keywords, SRS §3). */
  keywords?: string[];
  description: string;
  /** Default placement and where it may be placed (SRS §7.3: "must declare"). */
  placement: { default: Placement; allowed: Placement[] };
  /**
   * Indicators with the same scale group can share a pane's price scale. "price" = plotted in price
   * units (moving averages, bands); those share the main chart's scale when overlaid.
   */
  scaleGroup: string;
  params: ParamDef[];
  outputs: OutputDef[];
  levels?: LevelDef[];
  fills?: FillDef[];
  /**
   * Bars needed before the first fully valid value (SRS §9.2-14). Used to warn when not enough
   * history is loaded, and by tests.
   */
  warmup(p: Params): number;
  /** Needs a second instrument's closes in MarketSeries.compare (key of the instrument param). */
  compareParam?: string;
  /** Create the starting state for a full calculation. */
  init(p: Params, ctx: CalcContext): S;
  /**
   * Process ONE bar. Mutate `state`, write outputs through `w`. Must not throw on odd data:
   * NaN inputs and zero denominators produce NaN outputs. Must only use `bar` and `state`
   * (that is what keeps calculations causal).
   */
  next(state: S, bar: Bar, w: OutputWriter, p: Params, ctx: CalcContext): void;
}

/* ------------------------------------------------------------------------------------------------
 * Calculation results (Layer 1 -> Layer 3)
 * --------------------------------------------------------------------------------------------- */

/** How the last update was computed (shown in diagnostics). */
export type CalcMode = "full" | "append" | "update-last" | "from-checkpoint" | "replay" | "cached" | "none";

export interface CalcStats {
  mode: CalcMode;
  /** First bar index that was (re)calculated in the last update. */
  from: number;
  /** Bars processed in the last update. */
  processed: number;
  /** Milliseconds the last update took. */
  ms: number;
}

/** Read-only view of an indicator's output, aligned to bar indices of the input series. */
export interface CalculationResult {
  /** Number of bars calculated (= input length, or the replay position). */
  readonly length: number;
  /** One array per output, in `outputs` order. NaN = no value. */
  readonly values: readonly Float64Array[];
  /** Palette index per bar per output (0 = main colour). */
  readonly colors: readonly Uint8Array[];
  /** 1 where a segmented output starts a new segment. */
  readonly breaks: readonly Uint8Array[];
  /** Bars before this index are confirmed; bars at or after it may still change (open candle). */
  readonly confirmedLength: number;
}
