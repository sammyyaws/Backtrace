import { contrastText, isHex, rgba } from "../colors";
import { add, mul, norm, sub } from "../geometry";
import { dashFor, NO_CAPS } from "../style";
import type {
  Anchor, BuildContext, FibLevel, LineStyleKind, OptionDef, Point, PolyShape, Shape, Stroke, StyleCaps, TextShape, ToolDefinition,
} from "../types";

/**
 * Small helpers shared by all tools: turn style settings into strokes/fills/labels and
 * build common shapes. A tool should read like geometry, not like canvas plumbing.
 */

export const LINE_CAPS: StyleCaps = { ...NO_CAPS, line: true, arrows: true, extend: true };
export const FIXED_LINE_CAPS: StyleCaps = { ...NO_CAPS, line: true };
export const SHAPE_CAPS: StyleCaps = { ...NO_CAPS, line: true, fill: true };
export const TEXT_CAPS: StyleCaps = { ...NO_CAPS, line: true, fill: false, text: true };
export const NO_CAPS_TEXT: StyleCaps = { ...NO_CAPS };

export function strokeOf(
  c: BuildContext<unknown>,
  over: { color?: string; width?: number; style?: LineStyleKind; opacity?: number } = {},
): Stroke {
  const width = over.width ?? c.style.lineWidth;
  return {
    color: rgba(over.color ?? c.style.lineColor, over.opacity ?? c.style.lineOpacity),
    width,
    dash: dashFor(over.style ?? c.style.lineStyle, width),
  };
}

/** Fill paint, or undefined when fill is switched off. */
export function fillOf(c: BuildContext<unknown>, color?: string, opacity?: number): string | undefined {
  return c.style.fillEnabled ? rgba(color ?? c.style.fillColor, opacity ?? c.style.fillOpacity) : undefined;
}

export const seg = (a: Point, b: Point, stroke: Stroke, extra: Partial<PolyShape> = {}): PolyShape => ({
  type: "poly", pts: [a, b], stroke, ...extra,
});

export const path = (pts: Point[], stroke: Stroke, extra: Partial<PolyShape> = {}): PolyShape => ({
  type: "poly", pts, stroke, ...extra,
});

/** Closed shape with the style's fill and (optionally) border. */
export function area(c: BuildContext<unknown>, pts: Point[], extra: Partial<PolyShape> = {}): PolyShape {
  return {
    type: "poly",
    pts,
    closed: true,
    fill: fillOf(c),
    stroke: c.style.borderEnabled ? strokeOf(c) : undefined,
    ...extra,
  };
}

export const rectPts = (a: Point, b: Point): Point[] => [
  { x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y },
];

/** Text label in the drawing's text style. */
export function label(c: BuildContext<unknown>, x: number, y: number, text: string, over: Partial<TextShape> = {}): TextShape {
  const s = c.style;
  return {
    type: "text",
    x, y, text,
    size: s.fontSize,
    family: s.fontFamily,
    bold: s.bold,
    italic: s.italic,
    underline: s.underline,
    color: rgba(s.textColor, s.textOpacity),
    align: s.textAlign,
    baseline: "top",
    bg: s.bgEnabled ? rgba(s.bgColor, s.bgOpacity) : undefined,
    border: s.bgEnabled && s.borderEnabled ? strokeOf(c, { width: 1 }) : undefined,
    padding: s.padding,
    ...over,
  };
}

/** Small readout badge (measurements, ratios): coloured background, readable text. Does not select the drawing. */
export function badge(
  c: BuildContext<unknown>,
  x: number,
  y: number,
  text: string,
  over: { color?: string; align?: TextShape["align"]; baseline?: TextShape["baseline"]; size?: number; hit?: boolean } = {},
): TextShape {
  const color = over.color ?? c.style.lineColor;
  return {
    type: "text",
    x, y, text,
    size: over.size ?? Math.max(10, Math.min(13, c.style.fontSize - 1)),
    family: c.style.fontFamily,
    color: contrastText(color),
    align: over.align ?? "center",
    baseline: over.baseline ?? "middle",
    bg: rgba(color, 0.92),
    padding: 3,
    hit: over.hit ?? false,
  };
}

/** Plain small text in a given colour (level labels, point names). Does not select the drawing. */
export function note(
  c: BuildContext<unknown>,
  x: number,
  y: number,
  text: string,
  color: string,
  over: Partial<TextShape> = {},
): TextShape {
  return {
    type: "text",
    x, y, text,
    size: Math.max(10, Math.min(13, c.style.fontSize - 1)),
    family: c.style.fontFamily,
    color: rgba(color, 1),
    align: "left",
    baseline: "middle",
    padding: 1,
    hit: false,
    ...over,
  };
}

/** Filled triangle whose tip is at `tip`, pointing away from `from`. */
export function arrowHead(tip: Point, from: Point, size: number, color: string, hit: PolyShape["hit"] = "none"): PolyShape {
  const dir = norm(sub(tip, from));
  const back = sub(tip, mul(dir, size));
  const side = { x: -dir.y * size * 0.45, y: dir.x * size * 0.45 };
  return { type: "poly", pts: [tip, add(back, side), sub(back, side)], closed: true, fill: color, hit };
}

/** Arrowheads for the style's start/end arrow settings on the segment a-b. */
export function lineArrows(c: BuildContext<unknown>, a: Point, b: Point): PolyShape[] {
  const out: PolyShape[] = [];
  const size = 8 + c.style.lineWidth * 2;
  const color = rgba(c.style.lineColor, c.style.lineOpacity);
  if (c.style.endArrow) out.push(arrowHead(b, a, size, color));
  if (c.style.startArrow) out.push(arrowHead(a, b, size, color));
  return out;
}

/** "+12.50" / "-3.20" using the instrument's precision. */
export const signed = (c: BuildContext<unknown>, v: number) => `${v < 0 ? "-" : "+"}${c.fmt.price(Math.abs(v))}`;

export const finiteOr = (v: number, d = 0) => (Number.isFinite(v) ? v : d);

/* ------------------------------------------------------------------ props */

const clampNum = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function sanitizeLevels(raw: unknown, fallback: FibLevel[]): FibLevel[] {
  if (!Array.isArray(raw)) return fallback.map((l) => ({ ...l }));
  const out: FibLevel[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    if (typeof r.value !== "number" || !Number.isFinite(r.value)) continue;
    out.push({
      value: clampNum(r.value, -100, 1000),
      color: isHex(r.color) ? r.color.toLowerCase() : "#787b86",
      visible: typeof r.visible === "boolean" ? r.visible : true,
      width: typeof r.width === "number" && r.width > 0 && r.width <= 10 ? r.width : undefined,
      lineStyle: r.lineStyle === "dashed" || r.lineStyle === "dotted" || r.lineStyle === "solid" ? r.lineStyle : undefined,
    });
  }
  return out;
}

/** Validates stored props against the defaults' types and the tool's option definitions. */
export function makeSanitizer<P extends object>(defaults: P, options: OptionDef[] = []) {
  return (raw: unknown): P => {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, def] of Object.entries(defaults)) {
      const v = r[key];
      const opt = options.find((o) => o.key === key);
      if (key === "levels" && Array.isArray(def)) out[key] = sanitizeLevels(v, def as FibLevel[]);
      else if (typeof def === "boolean") out[key] = typeof v === "boolean" ? v : def;
      else if (typeof def === "number") {
        const n = typeof v === "number" && Number.isFinite(v) ? v : def;
        out[key] = opt?.type === "number" ? clampNum(n, opt.min, opt.max) : n;
      } else if (typeof def === "string") {
        if (opt?.type === "select") out[key] = opt.choices.some((ch) => ch.value === v) ? v : def;
        else if (opt?.type === "color") out[key] = isHex(v) ? v.toLowerCase() : def;
        else out[key] = typeof v === "string" ? v.slice(0, 2000) : def;
      } else out[key] = def;
    }
    return out as P;
  };
}

/** Declare a tool; props validation is derived from `defaultProps` and `options` unless given. */
export function defineTool<P extends object>(
  def: Omit<ToolDefinition<P>, "sanitizeProps"> & { sanitizeProps?: ToolDefinition<P>["sanitizeProps"] },
): ToolDefinition<P> {
  return { ...def, sanitizeProps: def.sanitizeProps ?? makeSanitizer(def.defaultProps, def.options) };
}

export const EMPTY_PROPS = {} as Record<string, never>;

/** All tool builders may return fewer shapes for degenerate input; this keeps result lists tidy. */
export const compact = (shapes: (Shape | null | undefined | false | "")[]): Shape[] => shapes.filter(Boolean) as Shape[];

export const anchorsEqual = (a: Anchor, b: Anchor) => a.time === b.time && a.price === b.price;
