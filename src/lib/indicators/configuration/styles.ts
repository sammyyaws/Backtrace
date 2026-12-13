import { isHex } from "@/lib/drawing/colors";
import { PLOT_TYPES, type IndicatorDefinition, type OutputDef, type PlotType } from "../core/types";

/**
 * Indicator Engine — visual configuration (SRS §6).
 *
 * Every component of an indicator is styled separately (SRS §6.5): each output line or histogram,
 * each horizontal level, and each fill. Colours are 6-digit hex plus a separate opacity, the same
 * model the drawing engine's shared colour picker uses (SRS §6: no second colour system).
 */

export const LINE_STYLES = ["solid", "dashed", "dotted"] as const;
export type LineStyleName = (typeof LINE_STYLES)[number];

export interface OutputStyle {
  visible: boolean;
  plot: PlotType;
  /** Main colour (palette index 0). */
  color: string;
  /** Extra palette colours in `OutputDef.palette` order (e.g. falling histogram bars). */
  palette: string[];
  /** Line / column transparency, 0..1. */
  opacity: number;
  lineWidth: number;
  lineStyle: LineStyleName;
  /** Area and baseline plots: opacity of the filled area, 0..1. */
  fillOpacity: number;
  /** Baseline plot: colour of the part below the base (above uses `color`). */
  colorBelow: string;
  /** Histogram plot: column width as % of the bar spacing (SRS §6.2 column width). */
  columnWidth: number;
}

export interface LevelStyle {
  visible: boolean;
  color: string;
  opacity: number;
  lineWidth: number;
  lineStyle: LineStyleName;
}

export interface FillStyle {
  visible: boolean;
  color: string;
  /** Colour used where the upper side is below the lower side (Ichimoku cloud). */
  colorBelow: string;
  opacity: number;
}

export interface IndicatorStyles {
  outputs: Record<string, OutputStyle>;
  levels: Record<string, LevelStyle>;
  fills: Record<string, FillStyle>;
  /** Decimal places in the legend and scale; null = automatic. */
  precision: number | null;
}

export function defaultOutputStyle(o: OutputDef): OutputStyle {
  return {
    visible: !o.hidden,
    plot: o.plot,
    color: o.color,
    palette: (o.palette ?? []).map((p) => p.color),
    opacity: o.opacity ?? 1,
    lineWidth: o.lineWidth ?? (o.plot === "circles" ? 2 : 1),
    lineStyle: "solid",
    fillOpacity: 0.25,
    colorBelow: o.palette?.[0]?.color ?? "#ef5350",
    columnWidth: 80,
  };
}

/** Styles an indicator starts with (and "Reset" restores). */
export function defaultStyles(def: IndicatorDefinition): IndicatorStyles {
  const outputs: Record<string, OutputStyle> = {};
  for (const o of def.outputs) outputs[o.key] = defaultOutputStyle(o);
  const levels: Record<string, LevelStyle> = {};
  for (const l of def.levels ?? []) levels[l.key] = { visible: true, color: l.color, opacity: 0.6, lineWidth: 1, lineStyle: "dashed" };
  const fills: Record<string, FillStyle> = {};
  for (const f of def.fills ?? []) fills[f.key] = { visible: true, color: f.color, colorBelow: f.colorBelow ?? f.color, opacity: f.opacity };
  return { outputs, levels, fills, precision: null };
}

/* ------------------------------------------------------------------------------------------------
 * Sanitising (stored data may be old, partial or damaged)
 * --------------------------------------------------------------------------------------------- */

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const hex = (v: unknown, d: string) => (isHex(v) ? (v as string).toLowerCase() : d);
const unit = (v: unknown, d: number) => (typeof v === "number" && v >= 0 && v <= 1 ? v : d);
const width = (v: unknown, d: number) => (typeof v === "number" && v >= 1 && v <= 8 ? Math.round(v) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const lineStyle = (v: unknown, d: LineStyleName) => ((LINE_STYLES as readonly unknown[]).includes(v) ? (v as LineStyleName) : d);

/**
 * Keep valid stored style values, fill everything else from the defaults. Unknown components
 * (removed in a later version) are dropped; new components get their defaults.
 */
export function sanitizeStyles(def: IndicatorDefinition, raw: unknown): IndicatorStyles {
  const r = obj(raw);
  const d = defaultStyles(def);
  const outputs: Record<string, OutputStyle> = {};
  for (const o of def.outputs) {
    const s = obj(obj(r.outputs)[o.key]);
    const base = d.outputs[o.key];
    const palette = Array.isArray(s.palette) ? s.palette : [];
    outputs[o.key] = {
      visible: bool(s.visible, base.visible),
      plot: (PLOT_TYPES as readonly unknown[]).includes(s.plot) ? (s.plot as PlotType) : base.plot,
      color: hex(s.color, base.color),
      palette: base.palette.map((c, i) => hex(palette[i], c)),
      opacity: unit(s.opacity, base.opacity),
      lineWidth: width(s.lineWidth, base.lineWidth),
      lineStyle: lineStyle(s.lineStyle, base.lineStyle),
      fillOpacity: unit(s.fillOpacity, base.fillOpacity),
      colorBelow: hex(s.colorBelow, base.colorBelow),
      columnWidth: typeof s.columnWidth === "number" && s.columnWidth >= 10 && s.columnWidth <= 100 ? Math.round(s.columnWidth) : base.columnWidth,
    };
  }
  const levels: Record<string, LevelStyle> = {};
  for (const [key, base] of Object.entries(d.levels)) {
    const s = obj(obj(r.levels)[key]);
    levels[key] = {
      visible: bool(s.visible, base.visible),
      color: hex(s.color, base.color),
      opacity: unit(s.opacity, base.opacity),
      lineWidth: width(s.lineWidth, base.lineWidth),
      lineStyle: lineStyle(s.lineStyle, base.lineStyle),
    };
  }
  const fills: Record<string, FillStyle> = {};
  for (const [key, base] of Object.entries(d.fills)) {
    const s = obj(obj(r.fills)[key]);
    fills[key] = { visible: bool(s.visible, base.visible), color: hex(s.color, base.color), colorBelow: hex(s.colorBelow, base.colorBelow), opacity: unit(s.opacity, base.opacity) };
  }
  const precision = typeof r.precision === "number" && Number.isInteger(r.precision) && r.precision >= 0 && r.precision <= 10 ? r.precision : null;
  return { outputs, levels, fills, precision };
}
