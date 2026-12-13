import { dist, ellipsePoints, lerp, mid, norm, perp, add, mul, pt, sub, lineSpan } from "../geometry";
import type { BuildContext, FibLevel, Point, Shape } from "../types";
import { DEFAULT_FIB_LEVELS, FIB_SEQUENCE_LEVELS, levelText, visibleLevels } from "./fibLevels";
import { defineTool, note, path, seg, SHAPE_CAPS, strokeOf } from "./kit";
import { rgba } from "../colors";

/**
 * Fibonacci tools (Drawing Tools Spec §2.5). All of them share one `levels` list that the user
 * can edit (add, remove, recolour, hide), plus label switches and a reverse switch.
 */

interface FibProps {
  levels: FibLevel[];
  reverse: boolean;
  showPrice: boolean;
  showPercent: boolean;
  showLabels: boolean;
  fillBands: boolean;
}

const BASE_PROPS: FibProps = {
  levels: DEFAULT_FIB_LEVELS,
  reverse: false,
  showPrice: true,
  showPercent: false,
  showLabels: true,
  fillBands: true,
};

const BASE_OPTIONS = [
  { key: "levels", label: "Levels", type: "levels" as const },
  { key: "reverse", label: "Reverse direction", type: "boolean" as const },
  { key: "showLabels", label: "Show labels", type: "boolean" as const },
  { key: "showPrice", label: "Show prices", type: "boolean" as const },
  { key: "showPercent", label: "Show percentages", type: "boolean" as const },
  { key: "fillBands", label: "Fill between levels", type: "boolean" as const },
];

const FIB_CAPS = { ...SHAPE_CAPS, extend: true, text: true };

function levelStroke(c: BuildContext<FibProps>, l: FibLevel) {
  return strokeOf(c, { color: l.color, width: l.width ?? Math.max(1, c.style.lineWidth - 1), style: l.lineStyle ?? c.style.lineStyle });
}

/** "0.618", "61.8%", with the price appended when enabled. */
function levelLabel(c: BuildContext<FibProps>, l: FibLevel, price?: number): string {
  const head = c.props.showPercent ? `${levelText(Math.round(l.value * 1000) / 10)}%` : levelText(l.value);
  return c.props.showPrice && price !== undefined ? `${head} (${c.fmt.price(price)})` : head;
}

/**
 * Horizontal levels between two x positions. `priceAt(l)` gives each level's price;
 * the style's extend flags push the lines past the anchors, and bands between neighbours are filled.
 */
function horizontalLevels(c: BuildContext<FibProps>, xa: number, xb: number, priceAt: (v: number) => number): Shape[] {
  const x0 = c.style.extendLeft ? c.view.x0 : Math.min(xa, xb);
  const x1 = c.style.extendRight ? c.view.x1 : Math.max(xa, xb);
  const levels = visibleLevels(c.props.levels).slice().sort((p, q) => p.value - q.value);
  const rows = levels.map((l) => ({ l, price: priceAt(l.value), y: c.map.y(priceAt(l.value)) }));
  const out: Shape[] = [];
  if (c.props.fillBands) {
    for (let i = 0; i < rows.length - 1; i++) {
      out.push({
        type: "poly", closed: true, hit: "fill",
        pts: [pt(x0, rows[i].y), pt(x1, rows[i].y), pt(x1, rows[i + 1].y), pt(x0, rows[i + 1].y)],
        fill: rgba(rows[i + 1].l.color, c.style.fillEnabled ? c.style.fillOpacity * 0.6 : 0),
      });
    }
  }
  for (const r of rows) {
    out.push(seg(pt(x0, r.y), pt(x1, r.y), levelStroke(c, r.l)));
    if (c.props.showLabels) out.push(note(c, x0 + 4, r.y - 7, levelLabel(c, r.l, r.price), r.l.color));
  }
  return out;
}

/** Trend line joining the anchors (dashed, so it reads as a guide). */
const guide = (c: BuildContext<FibProps>, a: Point, b: Point): Shape =>
  seg(a, b, strokeOf(c, { width: 1, style: "dashed", opacity: 0.7 }), { hit: "none" });

const fibTool = <P extends FibProps>(def: Parameters<typeof defineTool<P>>[0]) => defineTool<P>(def);

/* ------------------------------------------------------------------ price-level tools */

const retracement = fibTool<FibProps>({
  id: "fib-retracement",
  name: "Fibonacci Retracement",
  category: "fibonacci",
  description: "Displays Fibonacci retracement levels between two price points.",
  creation: { kind: "points", count: 2 },
  styleCaps: FIB_CAPS,
  defaultProps: BASE_PROPS,
  options: BASE_OPTIONS,
  unbounded: true,
  shortcut: "Alt+F",
  build(c) {
    const [a, b] = c.anchors;
    // Level 0 sits at the END point and level 1 at the START point (reverse swaps them).
    const [from, to] = c.props.reverse ? [a.price, b.price] : [b.price, a.price];
    return [...horizontalLevels(c, c.pts[0].x, c.pts[1].x, (v) => from + (to - from) * v), guide(c, c.pts[0], c.pts[1])];
  },
});

const extension = fibTool<FibProps>({
  id: "fib-extension",
  name: "Trend-Based Fibonacci Extension",
  category: "fibonacci",
  description: "Projects Fibonacci extension levels using three points.",
  creation: { kind: "points", count: 3 },
  styleCaps: FIB_CAPS,
  defaultProps: { ...BASE_PROPS, levels: [...DEFAULT_FIB_LEVELS, { value: 2, color: "#e91e63", visible: true }, { value: 2.618, color: "#f23645", visible: true }] },
  options: BASE_OPTIONS,
  unbounded: true,
  build(c) {
    const [a, b, p3] = c.anchors;
    if (!p3) return [guide(c, c.pts[0], c.pts[1])];
    // The A->B move is projected from C.
    const move = (b.price - a.price) * (c.props.reverse ? -1 : 1);
    return [
      ...horizontalLevels(c, c.pts[1].x, c.pts[2].x, (v) => p3.price + move * v),
      guide(c, c.pts[0], c.pts[1]),
      guide(c, c.pts[1], c.pts[2]),
    ];
  },
});

/** Fibonacci Channel: a trend line a-b, with parallel lines at fib multiples of the width set by point 3. */
const fibChannel = fibTool<FibProps>({
  id: "fib-channel",
  name: "Fibonacci Channel",
  category: "fibonacci",
  description: "Displays Fibonacci levels within a channel.",
  creation: { kind: "points", count: 3 },
  styleCaps: FIB_CAPS,
  defaultProps: BASE_PROPS,
  options: BASE_OPTIONS,
  unbounded: true,
  build(c) {
    const [a, b, p3] = c.pts;
    if (!p3) return [guide(c, a, b)];
    const d = sub(b, a);
    const yOnLine = d.x === 0 ? a.y : a.y + (d.y / d.x) * (p3.x - a.x);
    const width = pt(0, (p3.y - yOnLine) * (c.props.reverse ? -1 : 1));
    const levels = visibleLevels(c.props.levels).slice().sort((p, q) => p.value - q.value);
    const out: Shape[] = [];
    const lineAt = (v: number) => lineSpan(add(a, mul(width, v)), add(b, mul(width, v)), c.style.extendLeft, c.style.extendRight, c.view);
    if (c.props.fillBands) {
      for (let i = 0; i < levels.length - 1; i++) {
        const [p0, p1] = lineAt(levels[i].value), [q0, q1] = lineAt(levels[i + 1].value);
        out.push({ type: "poly", pts: [p0, p1, q1, q0], closed: true, hit: "fill", fill: rgba(levels[i + 1].color, c.style.fillEnabled ? c.style.fillOpacity * 0.6 : 0) });
      }
    }
    for (const l of levels) {
      const [p0, p1] = lineAt(l.value);
      out.push(seg(p0, p1, levelStroke(c, l)));
      if (c.props.showLabels) out.push(note(c, p1.x + 4, p1.y, levelLabel(c, l), l.color, { align: "left" }));
    }
    return out;
  },
});

/* ------------------------------------------------------------------ time tools */

const TIME_PROPS: FibProps = { ...BASE_PROPS, levels: FIB_SEQUENCE_LEVELS, showPrice: false, fillBands: false };
const TIME_OPTIONS = BASE_OPTIONS.filter((o) => o.key !== "showPrice" && o.key !== "fillBands");

/** Vertical lines at `x(v)` for each level, running through the whole plot area. */
function verticalLevels(c: BuildContext<FibProps>, xAt: (v: number) => number, text: (l: FibLevel) => string): Shape[] {
  const out: Shape[] = [];
  for (const l of visibleLevels(c.props.levels)) {
    const x = xAt(l.value);
    if (x < c.view.x0 - 2 || x > c.view.x1 + 2) continue;
    out.push(seg(pt(x, c.view.y0), pt(x, c.view.y1), levelStroke(c, l)));
    if (c.props.showLabels) out.push(note(c, x + 3, c.view.y0 + 10, text(l), l.color));
  }
  return out;
}

const timeZone = fibTool<FibProps>({
  id: "fib-time-zone",
  name: "Fibonacci Time Zone",
  category: "fibonacci",
  description: "Displays vertical Fibonacci-based time intervals.",
  creation: { kind: "points", count: 2 },
  styleCaps: { ...FIB_CAPS, extend: false },
  defaultProps: TIME_PROPS,
  options: TIME_OPTIONS,
  unbounded: true,
  build(c) {
    // The distance between the anchors is one unit; lines fall at 0, 1, 2, 3, 5, 8, ... units.
    const x0 = c.pts[0].x, unit = (c.pts[1].x - x0) * (c.props.reverse ? -1 : 1);
    return [...verticalLevels(c, (v) => x0 + unit * v, (l) => levelText(l.value)), guide(c, c.pts[0], c.pts[1])];
  },
});

const trendTime = fibTool<FibProps>({
  id: "fib-trend-time",
  name: "Fibonacci Trend-Based Time",
  category: "fibonacci",
  description: "Projects time intervals using Fibonacci relationships.",
  creation: { kind: "points", count: 3 },
  styleCaps: { ...FIB_CAPS, extend: false },
  defaultProps: {
    ...TIME_PROPS,
    levels: [0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.618].map((v, i) => ({ value: v, color: DEFAULT_FIB_LEVELS[i % DEFAULT_FIB_LEVELS.length].color, visible: true })),
  },
  options: TIME_OPTIONS,
  unbounded: true,
  build(c) {
    const [a, b, p3] = c.pts;
    if (!p3) return [guide(c, a, b)];
    // The A->B duration is repeated from C at each ratio.
    const span = (b.x - a.x) * (c.props.reverse ? -1 : 1);
    return [...verticalLevels(c, (v) => p3.x + span * v, (l) => levelText(l.value)), guide(c, a, b)];
  },
});

/* ------------------------------------------------------------------ radial tools */

const circles = fibTool<FibProps>({
  id: "fib-circles",
  name: "Fibonacci Circles",
  category: "fibonacci",
  description: "Displays circular Fibonacci levels.",
  creation: { kind: "points", count: 2 },
  styleCaps: FIB_CAPS,
  defaultProps: { ...BASE_PROPS, showPrice: false },
  options: BASE_OPTIONS.filter((o) => o.key !== "showPrice"),
  unbounded: true,
  build(c) {
    // Centre is the midpoint of the anchors and level 1 is a circle through both.
    const centre = mid(c.pts[0], c.pts[1]);
    const base = dist(c.pts[0], c.pts[1]) / 2;
    const levels = visibleLevels(c.props.levels).filter((l) => l.value > 0).sort((p, q) => q.value - p.value);
    const out: Shape[] = [];
    for (const l of levels) {
      const r = base * l.value;
      out.push({
        type: "poly", closed: true, pts: ellipsePoints(centre, r, r), stroke: levelStroke(c, l), hit: "stroke",
        fill: c.props.fillBands && c.style.fillEnabled ? rgba(l.color, c.style.fillOpacity * 0.25) : undefined,
      });
      if (c.props.showLabels) out.push(note(c, centre.x + r + 3, centre.y, levelLabel(c, l), l.color));
    }
    out.push(guide(c, c.pts[0], c.pts[1]));
    return out;
  },
});

const arcs = fibTool<FibProps>({
  id: "fib-arcs",
  name: "Fibonacci Arcs",
  category: "fibonacci",
  description: "Displays curved Fibonacci levels.",
  creation: { kind: "points", count: 2 },
  styleCaps: FIB_CAPS,
  defaultProps: { ...BASE_PROPS, showPrice: false, fillBands: false },
  options: BASE_OPTIONS.filter((o) => o.key !== "showPrice" && o.key !== "fillBands"),
  unbounded: true,
  build(c) {
    // Semicircles centred on the END point; level 1 reaches back to the start point's distance.
    const [a, b] = c.pts;
    const base = dist(a, b);
    const facing = Math.atan2(a.y - b.y, a.x - b.x) + (c.props.reverse ? 0 : Math.PI);
    const out: Shape[] = [];
    for (const l of visibleLevels(c.props.levels).filter((v) => v.value > 0)) {
      const r = base * l.value;
      const pts = ellipsePoints(b, r, r, 0, facing - Math.PI / 2, facing + Math.PI / 2, 60);
      out.push({ type: "poly", pts, stroke: levelStroke(c, l), hit: "stroke" });
      if (c.props.showLabels) out.push(note(c, pts[Math.floor(pts.length / 2)].x + 3, pts[Math.floor(pts.length / 2)].y, levelLabel(c, l), l.color));
    }
    out.push(guide(c, a, b));
    return out;
  },
});

const PHI = (1 + Math.sqrt(5)) / 2;

const spiral = defineTool({
  id: "fib-spiral",
  name: "Fibonacci Spiral",
  category: "fibonacci",
  description: "Creates a Fibonacci-based spiral.",
  creation: { kind: "points", count: 2 },
  styleCaps: { ...SHAPE_CAPS, fill: false },
  defaultProps: { turns: 3, clockwise: true },
  options: [
    { key: "turns", label: "Turns", type: "number", min: 1, max: 8, step: 0.5 },
    { key: "clockwise", label: "Clockwise", type: "boolean" },
  ],
  unbounded: true,
  build(c) {
    // Golden spiral: radius grows by PHI every quarter turn. Anchors are the centre and the outer end.
    const [centre, outer] = c.pts;
    const R = dist(centre, outer);
    if (R < 1) return [];
    const total = c.props.turns * Math.PI * 2;
    const a = R / Math.pow(PHI, total / (Math.PI / 2));
    const start = Math.atan2(outer.y - centre.y, outer.x - centre.x);
    const dir = c.props.clockwise ? 1 : -1;
    const pts: Point[] = [];
    const steps = Math.max(40, Math.ceil(c.props.turns * 64));
    for (let i = 0; i <= steps; i++) {
      const theta = (total * i) / steps;
      const r = a * Math.pow(PHI, theta / (Math.PI / 2));
      const ang = start - dir * (total - theta);
      pts.push(pt(centre.x + r * Math.cos(ang), centre.y + r * Math.sin(ang)));
    }
    return [path(pts, strokeOf(c), { round: true }), seg(centre, outer, strokeOf(c, { width: 1, style: "dashed", opacity: 0.6 }), { hit: "none" })];
  },
});

const wedge = fibTool<FibProps>({
  id: "fib-wedge",
  name: "Fibonacci Wedge",
  category: "fibonacci",
  description: "Displays Fibonacci-based wedge levels.",
  creation: { kind: "points", count: 3 },
  styleCaps: FIB_CAPS,
  defaultProps: { ...BASE_PROPS, showPrice: false, fillBands: false },
  options: BASE_OPTIONS.filter((o) => o.key !== "showPrice" && o.key !== "fillBands"),
  unbounded: true,
  build(c) {
    // Two rays leave the apex through B and C; arcs between the rays sit at fib multiples of |apex-B|.
    const [apex, b, p3] = c.pts;
    if (!p3) return [guide(c, apex, b)];
    const reach = Math.hypot(c.view.x1 - c.view.x0, c.view.y1 - c.view.y0) * 2;
    const dirB = norm(sub(b, apex)), dirC = norm(sub(p3, apex));
    const out: Shape[] = [
      seg(apex, add(apex, mul(dirB, reach)), strokeOf(c)),
      seg(apex, add(apex, mul(dirC, reach)), strokeOf(c)),
    ];
    const aB = Math.atan2(dirB.y, dirB.x);
    let aC = Math.atan2(dirC.y, dirC.x);
    // Take the short way round between the rays.
    while (aC - aB > Math.PI) aC -= Math.PI * 2;
    while (aC - aB < -Math.PI) aC += Math.PI * 2;
    const base = dist(apex, b);
    for (const l of visibleLevels(c.props.levels).filter((v) => v.value > 0)) {
      const pts = ellipsePoints(apex, base * l.value, base * l.value, 0, aB, aC, 40);
      out.push({ type: "poly", pts, stroke: levelStroke(c, l), hit: "stroke" });
      if (c.props.showLabels) out.push(note(c, pts[0].x + 3, pts[0].y, levelLabel(c, l), l.color));
    }
    return out;
  },
});

/* ------------------------------------------------------------------ fans */

const SPEED_LEVELS: FibLevel[] = [0.25, 0.382, 0.5, 0.618, 0.75, 1].map((v, i) => ({
  value: v, color: ["#787b86", "#ff9800", "#4caf50", "#089981", "#00bcd4", "#787b86"][i], visible: true,
}));

const speedFan = fibTool<FibProps>({
  id: "fib-speed-fan",
  name: "Fibonacci Speed Resistance Fan",
  category: "fibonacci",
  description: "Displays diagonal Fibonacci resistance and support lines.",
  creation: { kind: "points", count: 2 },
  styleCaps: FIB_CAPS,
  defaultProps: { ...BASE_PROPS, levels: SPEED_LEVELS, showPrice: false, fillBands: false },
  options: BASE_OPTIONS.filter((o) => o.key !== "showPrice" && o.key !== "fillBands"),
  unbounded: true,
  build(c) {
    // From the start point, rays go through the point at `level` of the vertical move (price levels)
    // and through the point at `level` of the horizontal move (time levels).
    const [a, b] = c.pts;
    const reach = Math.hypot(c.view.x1 - c.view.x0, c.view.y1 - c.view.y0) * 2;
    const out: Shape[] = [];
    const ray = (through: Point, l: FibLevel, text: string) => {
      const dir = norm(sub(through, a));
      if (dir.x === 0 && dir.y === 0) return;
      out.push(seg(a, add(a, mul(dir, reach)), levelStroke(c, l)));
      if (c.props.showLabels) out.push(note(c, through.x + 3, through.y, text, l.color));
    };
    for (const l of visibleLevels(c.props.levels)) {
      const v = c.props.reverse ? 1 - l.value : l.value;
      ray(pt(b.x, a.y + (b.y - a.y) * v), l, levelLabel(c, l));
      ray(pt(a.x + (b.x - a.x) * v, b.y), l, "");
    }
    out.push(seg(a, b, strokeOf(c, { width: 1, style: "dashed", opacity: 0.7 }), { hit: "none" }));
    out.push(seg(pt(a.x, b.y), b, strokeOf(c, { width: 1, opacity: 0.35 }), { hit: "none" }), seg(pt(b.x, a.y), b, strokeOf(c, { width: 1, opacity: 0.35 }), { hit: "none" }));
    return out;
  },
});

const pitchfan = fibTool<FibProps>({
  id: "pitchfan",
  name: "Pitchfan",
  category: "fibonacci",
  description: "Displays Fibonacci-based pitchfan lines.",
  creation: { kind: "points", count: 3 },
  styleCaps: FIB_CAPS,
  defaultProps: { ...BASE_PROPS, showPrice: false },
  options: BASE_OPTIONS.filter((o) => o.key !== "showPrice"),
  unbounded: true,
  build(c) {
    // Rays leave the first point and pass through the points on segment B-C at each level (0 = B, 1 = C).
    const [o, b, p3] = c.pts;
    if (!p3) return [guide(c, o, b)];
    const reach = Math.hypot(c.view.x1 - c.view.x0, c.view.y1 - c.view.y0) * 2;
    const levels = visibleLevels(c.props.levels).slice().sort((p, q) => p.value - q.value);
    const rays = levels.map((l) => {
      const through = lerp(b, p3, c.props.reverse ? 1 - l.value : l.value);
      const dir = norm(sub(through, o));
      return { l, through, end: add(o, mul(dir, reach)) };
    });
    const out: Shape[] = [];
    if (c.props.fillBands && c.style.fillEnabled) {
      for (let i = 0; i < rays.length - 1; i++) {
        out.push({ type: "poly", pts: [o, rays[i].end, rays[i + 1].end], closed: true, hit: "fill", fill: rgba(rays[i + 1].l.color, c.style.fillOpacity * 0.5) });
      }
    }
    for (const r of rays) {
      out.push(seg(o, r.end, levelStroke(c, r.l)));
      if (c.props.showLabels) out.push(note(c, r.through.x + 3, r.through.y, levelLabel(c, r.l), r.l.color));
    }
    out.push(seg(b, p3, strokeOf(c, { width: 1, style: "dashed", opacity: 0.7 }), { hit: "none" }));
    return out;
  },
});

export const FIB_TOOLS = [
  retracement, extension, fibChannel, timeZone, speedFan, trendTime, circles, spiral, arcs, wedge, pitchfan,
];

void perp;
