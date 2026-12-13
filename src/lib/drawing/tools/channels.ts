import { add, lerp, lineSpan, mul, norm, pt, regression, sub } from "../geometry";
import type { BuildContext, Point, PolyShape, Shape } from "../types";
import { compact, defineTool, EMPTY_PROPS, fillOf, seg, SHAPE_CAPS, strokeOf } from "./kit";

/** Channel and pitchfork tools (Drawing Tools Spec §2.3). */

const CHANNEL_CAPS = { ...SHAPE_CAPS, extend: true };

/** The style's extend flags applied to the line a-b, clipped to the plot area. */
const extended = (c: BuildContext<unknown>, a: Point, b: Point) =>
  lineSpan(a, b, c.style.extendLeft, c.style.extendRight, c.view);

/** Translucent band between two segments (hit-testable by its fill). */
function bandFill(c: BuildContext<unknown>, a0: Point, a1: Point, b1: Point, b0: Point): PolyShape | null {
  const fill = fillOf(c);
  return fill ? { type: "poly", pts: [a0, a1, b1, b0], closed: true, fill, hit: "fill" } : null;
}

/** Vertical offset from line a-b to point p3, measured at p3's x. Keeps the second line parallel. */
function verticalOffset(a: Point, b: Point, p3: Point): Point {
  const d = sub(b, a);
  if (d.x === 0) return { x: p3.x - a.x, y: 0 };
  return { x: 0, y: p3.y - (a.y + (d.y / d.x) * (p3.x - a.x)) };
}

/* ------------------------------------------------------------------ parallel channel */

const parallelChannel = defineTool({
  id: "parallel-channel",
  name: "Parallel Channel",
  category: "channels",
  description: "Draws two parallel lines around price movement.",
  creation: { kind: "points", count: 3 },
  styleCaps: CHANNEL_CAPS,
  defaultProps: { showMiddle: true },
  options: [{ key: "showMiddle", label: "Middle line", type: "boolean" }],
  unbounded: true,
  build(c) {
    const [a, b, p3] = c.pts;
    if (!p3) return [seg(...extended(c, a, b), strokeOf(c))];
    const off = verticalOffset(a, b, p3);
    const [p0, p1] = extended(c, a, b);
    const [q0, q1] = extended(c, add(a, off), add(b, off));
    return compact([
      bandFill(c, p0, p1, q1, q0),
      seg(p0, p1, strokeOf(c)),
      seg(q0, q1, strokeOf(c)),
      c.props.showMiddle && seg(lerp(p0, q0, 0.5), lerp(p1, q1, 0.5), strokeOf(c, { width: 1, style: "dashed" })),
    ]);
  },
});

/* ------------------------------------------------------------------ regression */

/**
 * Least-squares line through the CLOSE of every candle between the two anchors.
 * Returns pixel endpoints for offsets of `dev` standard deviations, or null if there are
 * fewer than two candles in range.
 */
function regressionLines(c: BuildContext<unknown>) {
  const t0 = Math.min(c.anchors[0].time, c.anchors[1].time);
  const t1 = Math.max(c.anchors[0].time, c.anchors[1].time);
  const i0 = c.data.lowerBound(t0);
  let i1 = c.data.lowerBound(t1);
  if (i1 >= c.data.count || c.data.times[i1] > t1) i1 -= 1;
  const closes: number[] = [];
  for (let i = i0; i <= i1 && i < c.data.count; i++) closes.push(c.data.close[i]);
  if (closes.length < 2) return null;
  const { slope, intercept, stdev } = regression(closes);
  const x0 = c.map.x(c.data.times[i0]);
  const x1 = c.map.x(c.data.times[i0 + closes.length - 1]);
  const last = closes.length - 1;
  return {
    line: (dev: number): [Point, Point] =>
      extended(c, pt(x0, c.map.y(intercept + dev * stdev)), pt(x1, c.map.y(intercept + slope * last + dev * stdev))),
  };
}

const regressionTrend = defineTool({
  id: "regression-trend",
  name: "Regression Trend",
  category: "channels",
  description: "Displays a linear regression trend line.",
  creation: { kind: "points", count: 2 },
  styleCaps: { ...CHANNEL_CAPS, fill: false },
  defaultProps: EMPTY_PROPS,
  unbounded: true,
  build(c) {
    const r = regressionLines(c);
    return [seg(...(r ? r.line(0) : [c.pts[0], c.pts[1]] as [Point, Point]), strokeOf(c))];
  },
});

const regressionChannel = defineTool({
  id: "regression-trend-channel",
  name: "Regression Trend Channel",
  category: "channels",
  description: "Displays a regression line with upper and lower boundaries.",
  creation: { kind: "points", count: 2 },
  styleCaps: CHANNEL_CAPS,
  defaultProps: { deviations: 2, showBase: true },
  options: [
    { key: "deviations", label: "Std. deviations", type: "number", min: 0.5, max: 5, step: 0.5 },
    { key: "showBase", label: "Regression line", type: "boolean" },
  ],
  unbounded: true,
  build(c) {
    const r = regressionLines(c);
    if (!r) return [seg(c.pts[0], c.pts[1], strokeOf(c))];
    const [u0, u1] = r.line(c.props.deviations);
    const [l0, l1] = r.line(-c.props.deviations);
    const [m0, m1] = r.line(0);
    return compact([
      bandFill(c, u0, u1, l1, l0),
      seg(u0, u1, strokeOf(c)),
      seg(l0, l1, strokeOf(c)),
      c.props.showBase && seg(m0, m1, strokeOf(c, { style: "dashed" })),
    ]);
  },
});

/* ------------------------------------------------------------------ flat top/bottom, disjoint */

const flatTopBottom = defineTool({
  id: "flat-top-bottom",
  name: "Flat Top/Bottom Channel",
  category: "channels",
  description: "Creates a channel with a horizontal upper or lower boundary.",
  creation: { kind: "points", count: 3 },
  styleCaps: CHANNEL_CAPS,
  defaultProps: EMPTY_PROPS,
  unbounded: true,
  build(c) {
    const [a, b, p3] = c.pts;
    const [t0, t1] = extended(c, a, b);
    if (!p3) return [seg(t0, t1, strokeOf(c))];
    // The flat boundary sits at the third point's price over the same x-range.
    const [h0, h1] = extended(c, pt(a.x, p3.y), pt(b.x, p3.y));
    return compact([bandFill(c, t0, t1, h1, h0), seg(t0, t1, strokeOf(c)), seg(h0, h1, strokeOf(c))]);
  },
});

const disjointChannel = defineTool({
  id: "disjoint-channel",
  name: "Disjoint Channel",
  category: "channels",
  description: "Creates a channel using independently positioned boundaries.",
  creation: { kind: "points", count: 4 },
  styleCaps: CHANNEL_CAPS,
  defaultProps: EMPTY_PROPS,
  unbounded: true,
  build(c) {
    const [a, b, p3, p4] = c.pts;
    const [t0, t1] = extended(c, a, b);
    if (!p3) return [seg(t0, t1, strokeOf(c))];
    // While the fourth point is missing, preview the second boundary parallel to the first.
    const [s0, s1] = extended(c, p3, p4 ?? add(p3, sub(b, a)));
    return compact([bandFill(c, t0, t1, s1, s0), seg(t0, t1, strokeOf(c)), seg(s0, s1, strokeOf(c))]);
  },
});

/* ------------------------------------------------------------------ pitchforks */

/**
 * Pitchfork family. Three points: handle P, pivots B and C. The median line runs from an
 * ORIGIN through M, the midpoint of BC; two tines run through B and C parallel to it.
 * Variants differ only in the median's origin and in which way the tines point:
 *   andrews         origin = P
 *   schiff          origin = P with its y moved halfway toward M's y
 *   modified-schiff origin = midpoint of P and M
 *   inside          origin = P, tines point back toward the origin
 */
type ForkVariant = "andrews" | "schiff" | "modified-schiff" | "inside";

function forkOrigin(variant: ForkVariant, p: Point, m: Point): Point {
  if (variant === "schiff") return pt(p.x, (p.y + m.y) / 2);
  if (variant === "modified-schiff") return lerp(p, m, 0.5);
  return p;
}

function buildFork(c: BuildContext<{ showLevels: boolean }>, variant: ForkVariant): Shape[] {
  const [p, b, p3] = c.pts;
  if (!p3) return [seg(p, b, strokeOf(c))];
  const m = lerp(b, p3, 0.5);
  const origin = forkOrigin(variant, p, m);
  const dir = norm(sub(m, origin));
  if (dir.x === 0 && dir.y === 0) return [seg(p, b, strokeOf(c))];

  const reach = Math.hypot(c.view.x1 - c.view.x0, c.view.y1 - c.view.y0) * 2;
  const ahead = (from: Point, sign = 1) => add(from, mul(dir, reach * sign));
  const tineSign = variant === "inside" ? -1 : 1;
  const bEnd = ahead(b, tineSign), cEnd = ahead(p3, tineSign);

  const out: Shape[] = compact([
    bandFill(c, b, bEnd, cEnd, p3),
    seg(origin, ahead(origin), strokeOf(c)),
    seg(b, bEnd, strokeOf(c)),
    seg(p3, cEnd, strokeOf(c)),
    seg(b, p3, strokeOf(c, { width: 1, style: "dashed" })),
    seg(p, b, strokeOf(c, { width: 1, style: "dotted" }), { hit: "none" }),
  ]);
  if (c.props.showLevels) {
    // Warning lines parallel to the median at 0.5 and 1.5 times the median-to-tine distance.
    const half = sub(p3, m);
    for (const k of [-1.5, -0.5, 0.5, 1.5]) {
      const from = add(origin, mul(half, k));
      out.push(seg(from, ahead(from), strokeOf(c, { width: 1, style: "dashed" }), { hit: "none" }));
    }
  }
  return out;
}

const makeFork = (id: string, name: string, description: string, variant: ForkVariant) =>
  defineTool({
    id, name, description,
    category: "channels",
    creation: { kind: "points", count: 3 },
    styleCaps: SHAPE_CAPS,
    defaultProps: { showLevels: false },
    options: [{ key: "showLevels", label: "Extra fork levels (0.5 / 1.5)", type: "boolean" }],
    unbounded: true,
    build: (c) => buildFork(c, variant),
  });

export const CHANNEL_TOOLS = [
  parallelChannel,
  regressionTrend,
  regressionChannel,
  flatTopBottom,
  disjointChannel,
  makeFork("schiff-pitchfork", "Schiff Pitchfork", "Creates a Schiff-style pitchfork.", "schiff"),
  makeFork("modified-schiff-pitchfork", "Modified Schiff Pitchfork", "Creates a modified Schiff pitchfork.", "modified-schiff"),
  makeFork("andrews-pitchfork", "Andrews Pitchfork", "Creates a three-point pitchfork.", "andrews"),
  makeFork("inside-pitchfork", "Inside Pitchfork", "Creates an inside pitchfork variation.", "inside"),
];
