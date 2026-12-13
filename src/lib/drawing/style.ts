import { clampOpacity, isHex } from "./colors";
import type { DrawingStyle, LineStyleKind, StyleCaps, TextAlign } from "./types";

/** The platform default drawing colour (Spec §3.5); users can change it for new drawings. */
export const DEFAULT_DRAWING_COLOR = "#2962ff";

export const LINE_STYLES: LineStyleKind[] = ["solid", "dashed", "dotted"];
export const LINE_WIDTHS = [1, 2, 3, 4, 5];
export const FONT_FAMILIES = [
  { value: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif", label: "Sans" },
  { value: "Georgia, 'Times New Roman', serif", label: "Serif" },
  { value: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", label: "Mono" },
];

export const DEFAULT_STYLE: DrawingStyle = {
  lineColor: DEFAULT_DRAWING_COLOR,
  lineOpacity: 1,
  lineWidth: 2,
  lineStyle: "solid",
  startArrow: false,
  endArrow: false,
  extendLeft: false,
  extendRight: false,
  fillEnabled: true,
  fillColor: DEFAULT_DRAWING_COLOR,
  fillOpacity: 0.18,
  borderEnabled: true,
  textColor: DEFAULT_DRAWING_COLOR,
  textOpacity: 1,
  fontSize: 14,
  fontFamily: FONT_FAMILIES[0].value,
  bold: false,
  italic: false,
  underline: false,
  textAlign: "left",
  bgEnabled: false,
  bgColor: "#131722",
  bgOpacity: 0.85,
  padding: 4,
};

export const NO_CAPS: StyleCaps = { line: false, fill: false, text: false, arrows: false, extend: false };

/** Dash pattern for a line style at a given width. */
export function dashFor(kind: LineStyleKind, width: number): number[] {
  if (kind === "dashed") return [width * 4 + 2, width * 3 + 2];
  if (kind === "dotted") return [Math.max(1, width), width * 2 + 1];
  return [];
}

const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const num = (v: unknown, d: number, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const color = (v: unknown, d: string) => (isHex(v) ? v.toLowerCase() : d);

/** Merge partial styles over the base, validating every value (used for stored data and templates). */
export function sanitizeStyle(raw: unknown, base: DrawingStyle = DEFAULT_STYLE): DrawingStyle {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    lineColor: color(r.lineColor, base.lineColor),
    lineOpacity: clampOpacity(r.lineOpacity, base.lineOpacity),
    lineWidth: num(r.lineWidth, base.lineWidth, 0.5, 20),
    lineStyle: LINE_STYLES.includes(r.lineStyle as LineStyleKind) ? (r.lineStyle as LineStyleKind) : base.lineStyle,
    startArrow: bool(r.startArrow, base.startArrow),
    endArrow: bool(r.endArrow, base.endArrow),
    extendLeft: bool(r.extendLeft, base.extendLeft),
    extendRight: bool(r.extendRight, base.extendRight),
    fillEnabled: bool(r.fillEnabled, base.fillEnabled),
    fillColor: color(r.fillColor, base.fillColor),
    fillOpacity: clampOpacity(r.fillOpacity, base.fillOpacity),
    borderEnabled: bool(r.borderEnabled, base.borderEnabled),
    textColor: color(r.textColor, base.textColor),
    textOpacity: clampOpacity(r.textOpacity, base.textOpacity),
    fontSize: num(r.fontSize, base.fontSize, 6, 96),
    fontFamily: typeof r.fontFamily === "string" && r.fontFamily.length < 200 ? r.fontFamily : base.fontFamily,
    bold: bool(r.bold, base.bold),
    italic: bool(r.italic, base.italic),
    underline: bool(r.underline, base.underline),
    textAlign: (["left", "center", "right"] as TextAlign[]).includes(r.textAlign as TextAlign) ? (r.textAlign as TextAlign) : base.textAlign,
    bgEnabled: bool(r.bgEnabled, base.bgEnabled),
    bgColor: color(r.bgColor, base.bgColor),
    bgOpacity: clampOpacity(r.bgOpacity, base.bgOpacity),
    padding: num(r.padding, base.padding, 0, 40),
  };
}

/**
 * Style for a new drawing: global defaults, then the tool's own look, then the user's saved
 * default colour, then the user's remembered style for this tool (Spec §3.5).
 */
export function newDrawingStyle(
  toolDefault: Partial<DrawingStyle> | undefined,
  userDefaultColor: string | null,
  rememberedForTool: Partial<DrawingStyle> | undefined,
): DrawingStyle {
  let style = sanitizeStyle(toolDefault, DEFAULT_STYLE);
  if (userDefaultColor && isHex(userDefaultColor) && !toolDefault?.lineColor) {
    style = { ...style, lineColor: userDefaultColor, fillColor: userDefaultColor, textColor: userDefaultColor };
  }
  return rememberedForTool ? sanitizeStyle(rememberedForTool, style) : style;
}
