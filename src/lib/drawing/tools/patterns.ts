import { rgba } from "../colors";
import { lerp, lineSpan } from "../geometry";
import type { BuildContext, Point, Shape } from "../types";
import { badge, compact, defineTool, EMPTY_PROPS, path, seg, SHAPE_CAPS, strokeOf } from "./kit";

/**
 * Pattern tools (Drawing Tools Spec §2.7). Each pattern is a fixed list of labelled points joined
 * by a polyline. Ratios are measured in PRICE between the anchors, never in pixels.
 */

const PATTERN_CAPS = { ...SHAPE_CAPS, text: true };

/** Wave degree styles shown by Elliott tools. */
const DEGREES = {
  numbers: ["0", "1", "2", "3", "4", "5"],
  roman: ["0", "I", "II", "III", "IV", "V"],
  parens: ["0", "(1)", "(2)", "(3)", "(4)", "(5)"],
  circled: ["0", "①", "②", "③", "④", "⑤"],
} as const;
type Degree = keyof typeof DEGREES;
const DEGREE_OPTION = {
  key: "degree", label: "Wave labels", type: "select" as const,
  choices: [{ value: "numbers", label: "1 2 3" }, { value: "roman", label: "I II III" }, { value: "parens", label: "(1) (2) (3)" }, { value: "circled", label: "① ② ③" }],
};

/** Joined polyline through all points. */
const polyline = (c: BuildContext<unknown>, pts: Point[]) => path(pts, strokeOf(c), { round: true });

/**
 * A label at each vertex. Labels go ABOVE a local high and BELOW a local low, so they never sit on the line.
 */
function vertexLabels(c: BuildContext<unknown>, pts: Point[], names: string[]): Shape[] {
  return pts.map((p, i) => {
    const prev = pts[i - 1], next = pts[i + 1];
    const isLow = (prev ? prev.y < p.y : true) && (next ? next.y < p.y : true);
    const isHigh = (prev ? prev.y > p.y : true) && (next ? next.y > p.y : true);
    const below = isLow && !isHigh;
    return names[i]
      ? badge(c, p.x, p.y + (below ? 14 : -14), names[i], { size: 11 })
      : null;
  }).filter(Boolean) as Shape[];
}

/** Ratio badge at the middle of segment a-b, e.g. "0.618". */
const ratioBadge = (c: BuildContext<unknown>, a: Point, b: Point, text: string): Shape => {
  const m = lerp(a, b, 0.5);
  return badge(c, m.x, m.y, text, { size: 10, color: "#787b86" });
};

/** |price(a) - price(b)| ratio of two price moves; "-" when the base is zero. */
const ratio = (num: number, den: number) => (den === 0 || !Number.isFinite(num / den) ? "-" : Math.abs(num / den).toFixed(3));
const move = (c: BuildContext<unknown>, i: number, j: number) => c.anchors[j].price - c.anchors[i].price;

const dashed = (c: BuildContext<unknown>) => strokeOf(c, { width: 1, style: "dashed", opacity: 0.7 });

/** Generic labelled wave tool: n points, a name per point. */
function waveTool(opts: {
  id: string; name: string; description: string; points: number; names: (degree: Degree) => string[]; degree?: boolean;
}) {
  return defineTool({
    id: opts.id, name: opts.name, description: opts.description,
    category: "patterns",
    creation: { kind: "points", count: opts.points },
    styleCaps: PATTERN_CAPS,
    defaultProps: { degree: "numbers" as Degree },
    options: opts.degree === false ? [] : [DEGREE_OPTION],
    build: (c) => [polyline(c, c.pts), ...vertexLabels(c, c.pts, opts.names(c.props.degree))],
  });
}

const impulse = waveTool({
  id: "elliott-impulse", name: "Elliott Impulse Wave", description: "Marks an Elliott impulse wave structure.",
  points: 6, names: (d) => [...DEGREES[d]],
});

const correction = waveTool({
  id: "elliott-correction", name: "Elliott Correction Wave", description: "Marks an Elliott corrective wave structure.",
  points: 4, degree: false, names: () => ["0", "A", "B", "C"],
});

const triangleWave = waveTool({
  id: "elliott-triangle", name: "Elliott Triangle Wave", description: "Marks an Elliott triangle wave structure.",
  points: 6, degree: false, names: () => ["0", "A", "B", "C", "D", "E"],
});

const doubleCombo = waveTool({
  id: "elliott-double-combo", name: "Elliott Double Combination", description: "Marks a double-combination wave structure.",
  points: 4, degree: false, names: () => ["0", "W", "X", "Y"],
});

const tripleCombo = waveTool({
  id: "elliott-triple-combo", name: "Elliott Triple Combination", description: "Marks a triple-combination wave structure.",
  points: 6, degree: false, names: () => ["0", "W", "X", "Y", "X", "Z"],
});

const threePoint = defineTool({
  id: "three-point-pattern",
  name: "Three-Point Pattern",
  category: "patterns",
  description: "Connects three selected chart points.",
  creation: { kind: "points", count: 3 },
  styleCaps: PATTERN_CAPS,
  defaultProps: EMPTY_PROPS,
  build: (c) => [polyline(c, c.pts), ...vertexLabels(c, c.pts, ["1", "2", "3"])],
});

/* ------------------------------------------------------------------ ABCD, drives */

const abcd = defineTool({
  id: "abcd",
  name: "ABCD Pattern",
  category: "patterns",
  description: "Draws an ABCD price pattern.",
  creation: { kind: "points", count: 4 },
  styleCaps: PATTERN_CAPS,
  defaultProps: { showRatios: true },
  options: [{ key: "showRatios", label: "Ratios", type: "boolean" }],
  build(c) {
    const [a, b, cc, d] = c.pts;
    const out: Shape[] = [polyline(c, c.pts), seg(a, cc, dashed(c), { hit: "none" }), seg(b, d, dashed(c), { hit: "none" }), ...vertexLabels(c, c.pts, ["A", "B", "C", "D"])];
    if (c.props.showRatios) {
      out.push(ratioBadge(c, b, cc, ratio(move(c, 1, 2), move(c, 0, 1))), ratioBadge(c, cc, d, ratio(move(c, 2, 3), move(c, 1, 2))));
    }
    return out;
  },
});

const threeDrives = defineTool({
  id: "three-drives",
  name: "Three Drives Pattern",
  category: "patterns",
  description: "Draws a three-drives pattern.",
  creation: { kind: "points", count: 6 },
  styleCaps: PATTERN_CAPS,
  defaultProps: { showRatios: true },
  options: [{ key: "showRatios", label: "Ratios", type: "boolean" }],
  build(c) {
    // Points: start, drive 1, correction A, drive 2, correction B, drive 3.
    const p = c.pts;
    const out: Shape[] = [polyline(c, p), ...vertexLabels(c, p, ["", "1", "A", "2", "B", "3"])];
    if (c.props.showRatios) {
      out.push(
        ratioBadge(c, p[1], p[2], ratio(move(c, 1, 2), move(c, 0, 1))),
        ratioBadge(c, p[3], p[4], ratio(move(c, 3, 4), move(c, 2, 3))),
        ratioBadge(c, p[2], p[3], ratio(move(c, 2, 3), move(c, 1, 2))),
        ratioBadge(c, p[4], p[5], ratio(move(c, 4, 5), move(c, 3, 4))),
      );
    }
    return out;
  },
});

/* ------------------------------------------------------------------ head and shoulders */

const headShoulders = defineTool({
  id: "head-shoulders",
  name: "Head and Shoulders",
  category: "patterns",
  description: "Marks a head-and-shoulders pattern.",
  creation: { kind: "points", count: 7 },
  styleCaps: PATTERN_CAPS,
  defaultProps: { showNeckline: true },
  options: [{ key: "showNeckline", label: "Neckline", type: "boolean" }],
  build(c) {
    // Points: start, left shoulder, left trough, head, right trough, right shoulder, end.
    const p = c.pts;
    const out: Shape[] = [];
    const fill = c.style.fillEnabled ? rgba(c.style.fillColor, c.style.fillOpacity) : undefined;
    if (fill) {
      out.push({ type: "poly", pts: [p[2], p[3], p[4]], closed: true, fill, hit: "fill" });
    }
    out.push(polyline(c, p));
    if (c.props.showNeckline) {
      // Neckline through the two troughs, reaching from the left shoulder to the end point.
      const [n0, n1] = lineSpan(p[2], p[4], true, true, { x0: p[1].x, x1: p[6].x, y0: c.view.y0, y1: c.view.y1 });
      out.push(seg(n0, n1, strokeOf(c, { style: "dashed" })));
    }
    out.push(...vertexLabels(c, [p[1], p[3], p[5]], ["Left Shoulder", "Head", "Right Shoulder"]));
    return out;
  },
});

/* ------------------------------------------------------------------ harmonic patterns */

/** Two filled triangles (X-A-B and B-C-D) with the connecting lines used by XABCD patterns. */
function harmonicShapes(c: BuildContext<unknown>): Shape[] {
  const [x, a, b, cc, d] = c.pts;
  const fill = c.style.fillEnabled ? rgba(c.style.fillColor, c.style.fillOpacity) : undefined;
  const out: Shape[] = [];
  if (fill) {
    out.push({ type: "poly", pts: [x, a, b], closed: true, fill, hit: "fill" });
    out.push({ type: "poly", pts: [b, cc, d], closed: true, fill, hit: "fill" });
  }
  out.push(polyline(c, c.pts));
  out.push(seg(x, b, dashed(c), { hit: "none" }), seg(b, d, dashed(c), { hit: "none" }), seg(a, cc, dashed(c), { hit: "none" }), seg(x, d, dashed(c), { hit: "none" }));
  return out;
}

const xabcd = defineTool({
  id: "xabcd",
  name: "XABCD Pattern",
  category: "patterns",
  description: "Draws a five-point harmonic pattern.",
  creation: { kind: "points", count: 5 },
  styleCaps: PATTERN_CAPS,
  defaultProps: { showRatios: true },
  options: [{ key: "showRatios", label: "Ratios", type: "boolean" }],
  build(c) {
    const out = [...harmonicShapes(c), ...vertexLabels(c, c.pts, ["X", "A", "B", "C", "D"])];
    if (c.props.showRatios) {
      const [x, a, b, cc, d] = c.pts;
      out.push(
        ratioBadge(c, x, b, ratio(move(c, 1, 2), move(c, 0, 1))),   // B retraces XA
        ratioBadge(c, a, cc, ratio(move(c, 2, 3), move(c, 1, 2))),  // C retraces AB
        ratioBadge(c, b, d, ratio(move(c, 3, 4), move(c, 2, 3))),   // D extends BC
        ratioBadge(c, x, d, ratio(move(c, 1, 4), move(c, 0, 1))),   // D retraces XA
      );
    }
    return out;
  },
});

const cypher = defineTool({
  id: "cypher",
  name: "Cypher Pattern",
  category: "patterns",
  description: "Draws a Cypher harmonic pattern.",
  creation: { kind: "points", count: 5 },
  styleCaps: PATTERN_CAPS,
  defaultProps: { showRatios: true },
  options: [{ key: "showRatios", label: "Ratios", type: "boolean" }],
  build(c) {
    const out = [...harmonicShapes(c), ...vertexLabels(c, c.pts, ["X", "A", "B", "C", "D"])];
    if (c.props.showRatios) {
      const [x, a, b, cc, d] = c.pts;
      out.push(
        ratioBadge(c, x, b, ratio(move(c, 1, 2), move(c, 0, 1))),   // B retraces XA (0.382 - 0.618)
        ratioBadge(c, a, cc, ratio(move(c, 0, 3), move(c, 0, 1))),  // C extends XA (1.272 - 1.414)
        ratioBadge(c, x, d, ratio(move(c, 3, 4), move(c, 0, 3))),   // D retraces XC (0.786)
        ratioBadge(c, b, d, ratio(move(c, 3, 4), move(c, 2, 3))),
      );
    }
    return out;
  },
});

const trianglePattern = defineTool({
  id: "triangle-pattern",
  name: "Triangle Pattern",
  category: "patterns",
  description: "Marks a triangle formation.",
  creation: { kind: "points", count: 4 },
  styleCaps: { ...PATTERN_CAPS, extend: true },
  defaultProps: EMPTY_PROPS,
  unbounded: true,
  build(c) {
    // Points alternate between the two boundaries: A and C on one, B and D on the other.
    const [a, b, cc, d] = c.pts;
    const [u0, u1] = lineSpan(a, cc, false, c.style.extendRight, c.view);
    const [l0, l1] = lineSpan(b, d, false, c.style.extendRight, c.view);
    const fill = c.style.fillEnabled ? rgba(c.style.fillColor, c.style.fillOpacity) : undefined;
    return compact([
      fill && ({ type: "poly", pts: [u0, u1, l1, l0], closed: true, fill, hit: "fill" } as Shape),
      seg(u0, u1, strokeOf(c)),
      seg(l0, l1, strokeOf(c)),
      polyline(c, c.pts),
      ...vertexLabels(c, c.pts, ["A", "B", "C", "D"]),
    ]);
  },
});

export const PATTERN_TOOLS = [
  impulse, correction, triangleWave, doubleCombo, tripleCombo, abcd, threeDrives, headShoulders, xabcd, cypher, trianglePattern, threePoint,
];
