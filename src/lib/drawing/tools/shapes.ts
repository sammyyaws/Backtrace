import { add, circleFrom3, dist, ellipsePoints, mul, norm, perp, pt, quadBezier, sub, thin } from "../geometry";
import type { Point } from "../types";
import { area, defineTool, EMPTY_PROPS, fillOf, lineArrows, path, rectPts, SHAPE_CAPS, strokeOf, LINE_CAPS, FIXED_LINE_CAPS } from "./kit";

/** Geometric shape tools (Drawing Tools Spec §2.4). */

/** Catmull-Rom spline through the points, flattened to a polyline (smooth Path tool). */
function smooth(pts: Point[], steps = 12): Point[] {
  if (pts.length < 3) return pts;
  const out: Point[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push(pt(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

const rectangle = defineTool({
  id: "rectangle",
  name: "Rectangle",
  category: "shapes",
  description: "Draws a rectangular area on the chart.",
  creation: { kind: "points", count: 2 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  shortcut: "Alt+R",
  build: (c) => [area(c, rectPts(c.pts[0], c.pts[1]))],
});

const rotatedRectangle = defineTool({
  id: "rotated-rectangle",
  name: "Rotated Rectangle",
  category: "shapes",
  description: "Draws a rectangle at an adjustable angle.",
  creation: { kind: "points", count: 3 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  build(c) {
    const [a, b, p3] = c.pts;
    if (!p3) return [path([a, b], strokeOf(c))];
    // First two points are one edge; the third sets the perpendicular width.
    const n = norm(perp(sub(b, a)));
    const off = mul(n, (p3.x - a.x) * n.x + (p3.y - a.y) * n.y);
    return [area(c, [a, b, add(b, off), add(a, off)])];
  },
});

const pathTool = defineTool({
  id: "path",
  name: "Path",
  category: "shapes",
  description: "Connects points with straight segments, e.g. to mark market structure highs and lows.",
  creation: { kind: "multi", min: 2 },
  styleCaps: { ...FIXED_LINE_CAPS, arrows: true },
  // Straight by default so swing points stay sharp. The key was "smooth" (default on); renaming it means
  // paths saved before the change load straight too, since the sanitizer drops keys it does not know.
  defaultProps: { curved: false },
  options: [{ key: "curved", label: "Smooth curve", type: "boolean" }],
  build(c) {
    const pts = c.props.curved ? smooth(c.pts) : c.pts;
    return [path(pts, strokeOf(c), { round: c.props.curved }), ...lineArrows(c, pts[Math.max(0, pts.length - 2)], pts[pts.length - 1])];
  },
});

const brush = defineTool({
  id: "brush",
  name: "Brush",
  category: "shapes",
  description: "Allows freehand drawing.",
  creation: { kind: "freehand" },
  styleCaps: FIXED_LINE_CAPS,
  defaultStyle: { lineWidth: 3 },
  defaultProps: EMPTY_PROPS,
  build: (c) => [path(smooth(thin(c.pts, 2), 4), strokeOf(c), { round: true })],
});

const highlighter = defineTool({
  id: "highlighter",
  name: "Highlighter",
  category: "shapes",
  description: "Highlights chart areas with a translucent stroke.",
  creation: { kind: "freehand" },
  styleCaps: FIXED_LINE_CAPS,
  defaultStyle: { lineColor: "#ffeb3b", lineWidth: 16, lineOpacity: 0.35 },
  defaultProps: EMPTY_PROPS,
  build: (c) => [path(smooth(thin(c.pts, 2), 4), strokeOf(c), { round: true })],
});

const circle = defineTool({
  id: "circle",
  name: "Circle",
  category: "shapes",
  description: "Draws a circle.",
  creation: { kind: "points", count: 2 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  build(c) {
    // First point is the centre, the second sits on the circumference.
    const r = dist(c.pts[0], c.pts[1]);
    return [area(c, ellipsePoints(c.pts[0], r, r))];
  },
});

const ellipse = defineTool({
  id: "ellipse",
  name: "Ellipse",
  category: "shapes",
  description: "Draws an ellipse.",
  creation: { kind: "points", count: 2 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  build(c) {
    // The two points are opposite corners of the ellipse's bounding box.
    const [a, b] = c.pts;
    const centre = pt((a.x + b.x) / 2, (a.y + b.y) / 2);
    return [area(c, ellipsePoints(centre, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2))];
  },
});

const triangle = defineTool({
  id: "triangle",
  name: "Triangle",
  category: "shapes",
  description: "Draws a triangle.",
  creation: { kind: "points", count: 3 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  build: (c) => [area(c, c.pts.length >= 3 ? c.pts : [...c.pts], c.pts.length >= 3 ? {} : { closed: false, fill: undefined })],
});

const arc = defineTool({
  id: "arc",
  name: "Arc",
  category: "shapes",
  description: "Draws an arc between selected points.",
  creation: { kind: "points", count: 3 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  build(c) {
    const [a, b, p3] = c.pts;
    // Points are start, end, and a third point the arc must pass through.
    const via = p3 ?? pt((a.x + b.x) / 2, (a.y + b.y) / 2 - 1);
    const circ = circleFrom3(a, via, b);
    if (!circ) return [path([a, b], strokeOf(c))];
    const angleOf = (p: Point) => Math.atan2(p.y - circ.c.y, p.x - circ.c.x);
    const a0 = angleOf(a), aV = angleOf(via);
    let a1 = angleOf(b);
    // Choose the sweep direction that passes through `via`.
    const norm2 = (x: number) => ((x % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const ccw = norm2(aV - a0) < norm2(a1 - a0);
    const sweep = ccw ? norm2(a1 - a0) : -norm2(a0 - a1);
    a1 = a0 + sweep;
    const pts = ellipsePoints(circ.c, circ.r, circ.r, 0, a0, a1);
    const fill = fillOf(c);
    return [path(pts, strokeOf(c), { closed: !!fill, fill, hit: fill ? "both" : "stroke" })];
  },
});

const curve = defineTool({
  id: "curve",
  name: "Curve",
  category: "shapes",
  description: "Draws a curved line.",
  creation: { kind: "points", count: 3 },
  styleCaps: LINE_CAPS,
  defaultStyle: { extendLeft: false, extendRight: false },
  defaultProps: EMPTY_PROPS,
  build(c) {
    const [a, b, ctrl] = c.pts;
    if (!ctrl) return [path([a, b], strokeOf(c))];
    // The third point is where the curve bends TOWARD: convert it to a Bezier control point so the curve passes through it.
    const control = pt(2 * ctrl.x - (a.x + b.x) / 2, 2 * ctrl.y - (a.y + b.y) / 2);
    const pts = quadBezier(a, control, b);
    return [path(pts, strokeOf(c), { round: true }), ...lineArrows(c, pts[pts.length - 2], pts[pts.length - 1])];
  },
});

const polyline = defineTool({
  id: "polyline",
  name: "Polyline",
  category: "shapes",
  description: "Connects multiple points using straight segments.",
  creation: { kind: "multi", min: 2 },
  styleCaps: { ...FIXED_LINE_CAPS, arrows: true },
  defaultProps: EMPTY_PROPS,
  build: (c) => [path(c.pts, strokeOf(c)), ...lineArrows(c, c.pts[Math.max(0, c.pts.length - 2)], c.pts[c.pts.length - 1])],
});

const polygon = defineTool({
  id: "polygon",
  name: "Polygon",
  category: "shapes",
  description: "Creates a closed shape using multiple points.",
  creation: { kind: "multi", min: 3 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  build: (c) => [area(c, c.pts, c.pts.length < 3 ? { closed: false, fill: undefined } : {})],
});

export const SHAPE_TOOLS = [
  rectangle, rotatedRectangle, pathTool, brush, highlighter, circle, ellipse, triangle, arc, curve, polyline, polygon,
];
