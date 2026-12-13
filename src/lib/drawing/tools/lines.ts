import { rgba } from "../colors";
import { lerp, lineSpan, pt, sub } from "../geometry";
import type { BuildContext, Point, Shape } from "../types";
import { badge, compact, defineTool, EMPTY_PROPS, label, LINE_CAPS, lineArrows, seg, signed, strokeOf, FIXED_LINE_CAPS } from "./kit";

/** Line tools (Drawing Tools Spec §2.2). */

/** A (possibly extended) line through two points with the style's arrows. */
function twoPointLine(c: BuildContext<unknown>, a: Point, b: Point): Shape[] {
  const [p, q] = lineSpan(a, b, c.style.extendLeft, c.style.extendRight, c.view);
  return [seg(p, q, strokeOf(c)), ...lineArrows(c, a, b)];
}

const trendline = defineTool({
  id: "trendline",
  name: "Trend Line",
  category: "lines",
  description: "Draws a line between two points.",
  creation: { kind: "points", count: 2 },
  styleCaps: LINE_CAPS,
  defaultProps: EMPTY_PROPS,
  unbounded: false,
  shortcut: "Alt+T",
  build: (c) => twoPointLine(c, c.pts[0], c.pts[1]),
});

const extendedLine = defineTool({
  id: "extended-line",
  name: "Extended Line",
  category: "lines",
  description: "Draws a line that extends in both directions.",
  creation: { kind: "points", count: 2 },
  styleCaps: LINE_CAPS,
  defaultStyle: { extendLeft: true, extendRight: true },
  defaultProps: EMPTY_PROPS,
  unbounded: true,
  build: (c) => twoPointLine(c, c.pts[0], c.pts[1]),
});

const ray = defineTool({
  id: "ray",
  name: "Ray",
  category: "lines",
  description: "Draws a line extending from an initial point in one direction.",
  creation: { kind: "points", count: 2 },
  styleCaps: LINE_CAPS,
  defaultStyle: { extendRight: true },
  defaultProps: EMPTY_PROPS,
  unbounded: true,
  build: (c) => twoPointLine(c, c.pts[0], c.pts[1]),
});

const trendLineArrows = defineTool({
  id: "trendline-arrows",
  name: "Trend Line with Arrows",
  category: "lines",
  description: "Draws a trend line with configurable arrowheads.",
  creation: { kind: "points", count: 2 },
  styleCaps: LINE_CAPS,
  defaultStyle: { startArrow: false, endArrow: true },
  defaultProps: EMPTY_PROPS,
  build: (c) => twoPointLine(c, c.pts[0], c.pts[1]),
});

const trendAngle = defineTool({
  id: "trend-angle",
  name: "Trend Angle",
  category: "lines",
  description: "Measures and displays the angle of a trend line.",
  creation: { kind: "points", count: 2 },
  styleCaps: LINE_CAPS,
  defaultProps: EMPTY_PROPS,
  build(c) {
    const [a, b] = c.pts;
    const d = sub(b, a);
    const degrees = (Math.atan2(-d.y, d.x) * 180) / Math.PI;
    const r = 32;
    const arc: Point[] = [];
    const end = Math.atan2(d.y, d.x);
    for (let i = 0; i <= 20; i++) {
      const ang = (end * i) / 20;
      arc.push(pt(a.x + r * Math.cos(ang), a.y + r * Math.sin(ang)));
    }
    return [
      ...twoPointLine(c, a, b),
      seg(a, pt(a.x + r + 28, a.y), strokeOf(c, { width: 1, style: "dashed" }), { hit: "none" }),
      { type: "poly", pts: arc, stroke: strokeOf(c, { width: 1 }), hit: "none" },
      badge(c, b.x + 8, b.y, `${degrees.toFixed(1)}°`, { align: "left" }),
    ];
  },
});

const infoLine = defineTool({
  id: "info-line",
  name: "Info Line",
  category: "lines",
  description: "Measures the price and time difference between two points.",
  creation: { kind: "points", count: 2 },
  styleCaps: LINE_CAPS,
  defaultProps: EMPTY_PROPS,
  build(c) {
    const [a, b] = c.pts;
    const [x, y] = c.anchors;
    const dPrice = y.price - x.price;
    const pct = x.price === 0 ? 0 : (dPrice / Math.abs(x.price)) * 100;
    const bars = Math.round(c.map.bars(x.time, y.time));
    const deg = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
    const m = lerp(a, b, 0.5);
    const text = `${signed(c, dPrice)} (${c.fmt.percent(pct)})\n${bars} bars, ${c.fmt.duration(y.time - x.time)}\n${deg.toFixed(1)}°`;
    return [...twoPointLine(c, a, b), badge(c, m.x, m.y - 30, text, { size: 11 })];
  },
});

/* Single-anchor lines: horizontal, vertical, cross, horizontal ray. */

function priceTag(c: BuildContext<unknown>, y: number, price: number): Shape {
  return badge(c, c.view.x1 - 4, y, c.fmt.price(price), { align: "right", baseline: "bottom", size: 11 });
}

const horizontalLine = defineTool({
  id: "horizontal-line",
  name: "Horizontal Line",
  category: "lines",
  description: "Draws a horizontal line across the chart.",
  creation: { kind: "points", count: 1 },
  styleCaps: { ...FIXED_LINE_CAPS },
  defaultProps: { showPrice: true },
  options: [{ key: "showPrice", label: "Show price", type: "boolean" }],
  unbounded: true,
  shortcut: "Alt+H",
  build(c) {
    const y = c.pts[0].y;
    return compact([
      seg(pt(c.view.x0, y), pt(c.view.x1, y), strokeOf(c)),
      c.props.showPrice && priceTag(c, y, c.anchors[0].price),
    ]);
  },
});

const horizontalRay = defineTool({
  id: "horizontal-ray",
  name: "Horizontal Ray",
  category: "lines",
  description: "Extends a horizontal line in one direction.",
  creation: { kind: "points", count: 1 },
  styleCaps: { ...FIXED_LINE_CAPS, extend: true },
  defaultProps: { showPrice: true, direction: "right" },
  options: [
    { key: "showPrice", label: "Show price", type: "boolean" },
    { key: "direction", label: "Direction", type: "select", choices: [{ value: "right", label: "Right" }, { value: "left", label: "Left" }] },
  ],
  unbounded: true,
  build(c) {
    const a = c.pts[0];
    const toRight = c.props.direction !== "left";
    const end = pt(toRight ? c.view.x1 : c.view.x0, a.y);
    return compact([
      seg(a, end, strokeOf(c)),
      c.props.showPrice && priceTag(c, a.y, c.anchors[0].price),
    ]);
  },
});

const verticalLine = defineTool({
  id: "vertical-line",
  name: "Vertical Line",
  category: "lines",
  description: "Draws a vertical line at a selected time.",
  creation: { kind: "points", count: 1 },
  styleCaps: { ...FIXED_LINE_CAPS },
  defaultProps: { showTime: true },
  options: [{ key: "showTime", label: "Show time", type: "boolean" }],
  unbounded: true,
  shortcut: "Alt+V",
  build(c) {
    const x = c.pts[0].x;
    return compact([
      seg(pt(x, c.view.y0), pt(x, c.view.y1), strokeOf(c)),
      c.props.showTime && badge(c, x, c.view.y1 - 4, c.fmt.time(c.anchors[0].time), { baseline: "bottom", size: 11 }),
    ]);
  },
});

const crossLine = defineTool({
  id: "cross-line",
  name: "Cross Line",
  category: "lines",
  description: "Combines horizontal and vertical lines.",
  creation: { kind: "points", count: 1 },
  styleCaps: { ...FIXED_LINE_CAPS },
  defaultProps: { showLabels: true },
  options: [{ key: "showLabels", label: "Show price and time", type: "boolean" }],
  unbounded: true,
  build(c) {
    const { x, y } = c.pts[0];
    return compact([
      seg(pt(c.view.x0, y), pt(c.view.x1, y), strokeOf(c)),
      seg(pt(x, c.view.y0), pt(x, c.view.y1), strokeOf(c)),
      c.props.showLabels && priceTag(c, y, c.anchors[0].price),
      c.props.showLabels && badge(c, x, c.view.y1 - 4, c.fmt.time(c.anchors[0].time), { baseline: "bottom", size: 11 }),
    ]);
  },
});

export const LINE_TOOLS = [
  trendline, extendedLine, trendAngle, horizontalLine, horizontalRay, verticalLine, crossLine, ray, infoLine, trendLineArrows,
];

// `label` and `rgba` are re-exported for sibling tool files that build on these helpers.
export { label, rgba };
