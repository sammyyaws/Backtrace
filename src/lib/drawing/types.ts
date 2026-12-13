/**
 * Core types of the Backtrace drawing engine.
 *
 * The engine is INDEPENDENT of the chart library (Drawing Tools Spec §1, §11): it knows
 * nothing about Lightweight Charts or React. A drawing is stored as time/price ANCHORS;
 * to show it, a tool turns anchors into SHAPES (screen-space primitives) and a renderer
 * paints them on any Canvas 2D context. The chart adapter only has to supply a Mapper
 * (time <-> x, price <-> y) and a canvas to paint on.
 *
 *   Drawing (stored)  --Mapper-->  screen points  --tool.build()-->  Shape[]  --render-->  canvas
 *                                                                        \--hit-test--> selection
 */

export interface Point { x: number; y: number }
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** A point in chart space. `time` is UTC seconds, so drawings survive zoom, resize and timeframe changes. */
export interface Anchor { time: number; price: number }

export type LineStyleKind = "solid" | "dashed" | "dotted";
export type TextAlign = "left" | "center" | "right";

/**
 * Every visual setting a drawing can have. All fields always exist (with defaults), and a tool's
 * `styleCaps` says which ones are meaningful for it, so the style editor shows only relevant controls.
 * Colour and opacity are separate (Spec §3.4). Border settings reuse the line settings.
 */
export interface DrawingStyle {
  lineColor: string;
  lineOpacity: number;
  lineWidth: number;
  lineStyle: LineStyleKind;
  startArrow: boolean;
  endArrow: boolean;
  extendLeft: boolean;
  extendRight: boolean;

  fillEnabled: boolean;
  fillColor: string;
  fillOpacity: number;
  /** Draw the outline of filled shapes (uses the line settings). */
  borderEnabled: boolean;

  textColor: string;
  textOpacity: number;
  fontSize: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  textAlign: TextAlign;
  /** Text box background. */
  bgEnabled: boolean;
  bgColor: string;
  bgOpacity: number;
  padding: number;
}

/** What a stored drawing looks like (Spec §7.5). */
export interface Drawing {
  id: string;
  /** Tool id from the registry, e.g. "trendline". */
  tool: string;
  name: string;
  /** The chart it belongs to. A drawing only appears on its own instrument (all timeframes). */
  instrumentId: string;
  anchors: Anchor[];
  style: DrawingStyle;
  /** Type-specific data (fib levels, text, position values...). Validated by the tool. */
  props: Record<string, unknown>;
  visible: boolean;
  locked: boolean;
  groupId?: string;
  createdAt: number;
  updatedAt: number;
}

/* ------------------------------------------------------------------ shapes */

export interface Stroke { color: string; width: number; dash: number[] }

/** Polyline or polygon. Curves, arcs and ellipses are flattened into points at build time. */
export interface PolyShape {
  type: "poly";
  pts: Point[];
  closed?: boolean;
  stroke?: Stroke;
  /** CSS colour. */
  fill?: string;
  /** What counts as "hitting" it; default "both". */
  hit?: "stroke" | "fill" | "both" | "none";
  round?: boolean;
}

export interface TextShape {
  type: "text";
  x: number;
  y: number;
  text: string;
  size: number;
  family: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color: string;
  align: TextAlign;
  /** Which part of the text sits at (x, y). */
  baseline: "top" | "middle" | "bottom";
  bg?: string;
  border?: Stroke;
  padding: number;
  /** Whether clicking the text selects the drawing; default true. */
  hit?: boolean;
}

export type Shape = PolyShape | TextShape;

/* ------------------------------------------------------------------ mapping */

/** Chart coordinate conversion supplied by the chart adapter. x/y are pixels in the plot area. */
export interface Mapper {
  x(time: number): number;
  y(price: number): number;
  time(x: number): number;
  price(y: number): number;
  /** Number of bars between two times (can be fractional or negative). */
  bars(t0: number, t1: number): number;
}

/** Read-only candle arrays for tools that look at market data (regression, bars pattern). */
export interface MarketData {
  readonly count: number;
  readonly times: ArrayLike<number>;
  readonly open: ArrayLike<number>;
  readonly high: ArrayLike<number>;
  readonly low: ArrayLike<number>;
  readonly close: ArrayLike<number>;
  /** Index of the first candle with time >= t (count if none). */
  lowerBound(t: number): number;
}

export interface Formatter {
  price(p: number): string;
  percent(v: number): string;
  time(t: number): string;
  duration(seconds: number): string;
}

export interface BuildContext<P = Record<string, unknown>> {
  anchors: Anchor[];
  /** Screen point of each anchor (same order). */
  pts: Point[];
  style: DrawingStyle;
  props: P;
  /** Visible plot area in pixels. */
  view: Rect;
  map: Mapper;
  data: MarketData;
  fmt: Formatter;
  /** True while the drawing is still being created (some tools show fewer parts). */
  draft: boolean;
}

/* ------------------------------------------------------------------ tools */

export type ToolCategory =
  | "lines" | "channels" | "shapes" | "fibonacci" | "gann" | "patterns" | "measure" | "annotations";

/** How a tool collects its anchors. */
export type Creation =
  /** A fixed number of clicks (or press-drag-release for two). */
  | { kind: "points"; count: number }
  /** Click to add points; finish with double-click, Enter, or by clicking the last point again. */
  | { kind: "multi"; min: number; max?: number }
  /** Press, drag and release (brush, highlighter). */
  | { kind: "freehand" };

/** Which style groups the editor shows for a tool. */
export interface StyleCaps { line: boolean; fill: boolean; text: boolean; arrows: boolean; extend: boolean }

export type OptionDef =
  | { key: string; label: string; type: "boolean" }
  | { key: string; label: string; type: "number"; min: number; max: number; step?: number }
  | { key: string; label: string; type: "select"; choices: { value: string; label: string }[] }
  | { key: string; label: string; type: "text"; multiline?: boolean }
  | { key: string; label: string; type: "color"; opacityKey?: string }
  | { key: string; label: string; type: "levels" };

export interface FibLevel {
  value: number;
  color: string;
  visible: boolean;
  /** Optional per-level overrides (Spec §4.4). */
  width?: number;
  lineStyle?: LineStyleKind;
}

export interface ToolDefinition<P extends object = Record<string, unknown>> {
  id: string;
  name: string;
  category: ToolCategory;
  /** One-line description (shown as a tooltip and in docs). */
  description: string;
  creation: Creation;
  styleCaps: StyleCaps;
  /** Overrides of the global default style for this tool. */
  defaultStyle?: Partial<DrawingStyle>;
  /** Tool-specific settings shown in the editor. */
  options?: OptionDef[];
  defaultProps: P;
  /** Validates stored props. Unknown or malformed values fall back to defaults. */
  sanitizeProps(raw: unknown): P;
  /** Anchors -> shapes. Must never throw or return NaN, even for degenerate anchors. */
  build(ctx: BuildContext<P>): Shape[];
  /** True when the drawing reaches beyond its anchors' bounding box (extended lines, fans, ...), so it is never culled. */
  unbounded?: boolean;
  /** Called when creation ends, e.g. to fill in derived anchors (a position tool's stop level). */
  complete?(anchors: Anchor[]): Anchor[];
  /** Called after every edit to keep anchors consistent (e.g. stop level shares the target's time). */
  normalize?(anchors: Anchor[], changedIndex: number | null): Anchor[];
  /** Optional keyboard shortcut to activate the tool, e.g. "Alt+T". */
  shortcut?: string;
}

// The registry stores tools of different prop types together.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTool = ToolDefinition<any>;
