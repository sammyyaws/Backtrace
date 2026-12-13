import { rgba } from "../colors";
import { lerp, pt } from "../geometry";
import type { Anchor, BuildContext, Point, Shape } from "../types";
import {
  arrowHead, badge, compact, defineTool, EMPTY_PROPS, note, rectPts, seg, SHAPE_CAPS, signed, strokeOf, FIXED_LINE_CAPS,
} from "./kit";

/** Measurement, position and projection tools (Drawing Tools Spec §2.8). */

const UP = "#089981";
const DOWN = "#f23645";

const pct = (from: number, to: number) => (from === 0 ? 0 : ((to - from) / Math.abs(from)) * 100);
const barCount = (c: BuildContext<unknown>) => Math.round(Math.abs(c.map.bars(c.anchors[0].time, c.anchors[1].time)));
const durationText = (c: BuildContext<unknown>) => c.fmt.duration(Math.abs(c.anchors[1].time - c.anchors[0].time));

/** Fill + outline for a measurement box, tinted by direction (green up, red down). */
function tintedBox(c: BuildContext<unknown>, a: Point, b: Point, up: boolean): Shape {
  const color = up ? UP : DOWN;
  return {
    type: "poly", pts: rectPts(a, b), closed: true,
    fill: c.style.fillEnabled ? rgba(color, c.style.fillOpacity) : undefined,
    stroke: c.style.borderEnabled ? strokeOf(c, { color, width: 1 }) : undefined,
  };
}

const priceRange = defineTool({
  id: "price-range",
  name: "Price Range",
  category: "measure",
  description: "Measures the price difference between two points.",
  creation: { kind: "points", count: 2 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  build(c) {
    const [a, b] = c.pts;
    const [p, q] = c.anchors;
    const x = (a.x + b.x) / 2;
    const up = q.price >= p.price;
    const d = q.price - p.price;
    return [
      tintedBox(c, pt(Math.min(a.x, b.x), a.y), pt(Math.max(a.x, b.x) || a.x + 1, b.y), up),
      seg(pt(x, a.y), pt(x, b.y), strokeOf(c, { color: up ? UP : DOWN })),
      arrowHead(pt(x, b.y), pt(x, a.y), 8, up ? UP : DOWN),
      badge(c, x, (a.y + b.y) / 2, `${signed(c, d)} (${c.fmt.percent(pct(p.price, q.price))})`, { color: up ? UP : DOWN }),
    ];
  },
});

const dateRange = defineTool({
  id: "date-range",
  name: "Date Range",
  category: "measure",
  description: "Measures the time difference between two points.",
  creation: { kind: "points", count: 2 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  build(c) {
    const [a, b] = c.pts;
    const y = (a.y + b.y) / 2;
    const st = strokeOf(c, { width: 1 });
    return [
      { type: "poly", pts: rectPts(pt(a.x, c.view.y0), pt(b.x, c.view.y1)), closed: true, fill: c.style.fillEnabled ? rgba(c.style.fillColor, c.style.fillOpacity) : undefined, hit: "fill" },
      seg(pt(a.x, c.view.y0), pt(a.x, c.view.y1), st),
      seg(pt(b.x, c.view.y0), pt(b.x, c.view.y1), st),
      seg(pt(a.x, y), pt(b.x, y), strokeOf(c)),
      arrowHead(pt(b.x, y), pt(a.x, y), 8, rgba(c.style.lineColor, c.style.lineOpacity)),
      badge(c, (a.x + b.x) / 2, y, `${barCount(c)} bars, ${durationText(c)}`),
    ];
  },
});

const dateAndPriceRange = defineTool({
  id: "date-price-range",
  name: "Date and Price Range",
  category: "measure",
  description: "Measures both time and price differences.",
  creation: { kind: "points", count: 2 },
  styleCaps: SHAPE_CAPS,
  defaultProps: EMPTY_PROPS,
  build(c) {
    const [a, b] = c.pts;
    const [p, q] = c.anchors;
    const up = q.price >= p.price;
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const col = up ? UP : DOWN;
    return [
      tintedBox(c, a, b, up),
      seg(pt(cx, a.y), pt(cx, b.y), strokeOf(c, { color: col, width: 1 })),
      seg(pt(a.x, cy), pt(b.x, cy), strokeOf(c, { color: col, width: 1 })),
      arrowHead(pt(cx, b.y), pt(cx, a.y), 7, col),
      arrowHead(pt(b.x, cy), pt(a.x, cy), 7, col),
      badge(c, cx, b.y + (b.y >= a.y ? 16 : -16), `${signed(c, q.price - p.price)} (${c.fmt.percent(pct(p.price, q.price))})\n${barCount(c)} bars, ${durationText(c)}`, { color: col, size: 11 }),
    ];
  },
});

/* ------------------------------------------------------------------ position tools */

type Side = "long" | "short";

/**
 * Position anchors are [entry, target, stop]. The stop shares the target's time and, until the
 * user moves it, mirrors the target distance on the other side of the entry (1:1 risk/reward).
 */
function fullPosition(anchors: Anchor[]): Anchor[] {
  const [entry, target] = anchors;
  const stop = anchors[2] ?? { time: target.time, price: entry.price - (target.price - entry.price) };
  return [entry, target, { time: target.time, price: stop.price }];
}

function positionTool(side: Side) {
  const long = side === "long";
  return defineTool({
    id: long ? "long-position" : "short-position",
    name: long ? "Long Position" : "Short Position",
    category: "measure",
    description: long
      ? "Visualises a potential long trade, including entry, stop loss and take profit."
      : "Visualises a potential short trade, including entry, stop loss and take profit.",
    creation: { kind: "points", count: 2 },
    styleCaps: { ...FIXED_LINE_CAPS, fill: true, text: true },
    defaultProps: { showStats: true, showDisclaimer: true },
    options: [
      { key: "showStats", label: "Show risk/reward", type: "boolean" },
      { key: "showDisclaimer", label: "Show estimate notice", type: "boolean" },
    ],
    complete: fullPosition,
    // Whatever the user drags, the stop keeps the target's time so the box stays rectangular.
    normalize: (anchors) => (anchors.length >= 3 ? fullPosition(anchors) : anchors),
    build(c) {
      const [entry, target, stop] = fullPosition(c.anchors);
      const x0 = c.map.x(entry.time), x1 = c.map.x(target.time);
      const left = Math.min(x0, x1), right = Math.max(x0, x1) || left + 1;
      const yE = c.map.y(entry.price), yT = c.map.y(target.price), yS = c.map.y(stop.price);
      const reward = Math.abs(target.price - entry.price);
      const risk = Math.abs(entry.price - stop.price);
      const rr = risk === 0 ? 0 : reward / risk;
      // On the "wrong" side of entry the numbers are negative (a stop beyond the target etc.), shown as given.
      const rewardSigned = (target.price - entry.price) * (long ? 1 : -1);
      const riskSigned = (entry.price - stop.price) * (long ? 1 : -1);
      const fillAlpha = c.style.fillEnabled ? c.style.fillOpacity + 0.07 : 0;
      const label = (y: number, text: string, color: string, below: boolean) =>
        badge(c, (left + right) / 2, y + (below ? 12 : -12), text, { color, size: 11 });

      const out: Shape[] = [
        { type: "poly", pts: rectPts(pt(left, yE), pt(right, yT)), closed: true, fill: rgba(UP, fillAlpha), stroke: strokeOf(c, { color: UP, width: 1 }) },
        { type: "poly", pts: rectPts(pt(left, yE), pt(right, yS)), closed: true, fill: rgba(DOWN, fillAlpha), stroke: strokeOf(c, { color: DOWN, width: 1 }) },
        seg(pt(left, yE), pt(right, yE), strokeOf(c, { width: 1 })),
      ];
      if (c.props.showStats) {
        const tp = `Target ${c.fmt.price(target.price)}  (${signed(c, target.price - entry.price)}, ${c.fmt.percent(pct(entry.price, target.price))})`;
        const sl = `Stop ${c.fmt.price(stop.price)}  (${signed(c, stop.price - entry.price)}, ${c.fmt.percent(pct(entry.price, stop.price))})`;
        out.push(
          label(yT, tp, UP, yT > yE),
          label(yS, sl, DOWN, yS > yE),
          badge(c, (left + right) / 2, yE, `Entry ${c.fmt.price(entry.price)}   R:R ${rr.toFixed(2)}`, { color: "#787b86", size: 11 }),
          note(c, left + 4, yE + (yS > yE ? 26 : -26), `Risk ${c.fmt.price(Math.abs(riskSigned))} (${Math.abs(pct(entry.price, stop.price)).toFixed(2)}%)  Reward ${c.fmt.price(Math.abs(rewardSigned))} (${Math.abs(pct(entry.price, target.price)).toFixed(2)}%)`, "#b2b5be"),
        );
      }
      if (c.props.showDisclaimer) out.push(note(c, left + 4, Math.min(yT, yS) - 4, "Analytical estimate, not an executed trade", "#787b86", { size: 10 }));
      return out;
    },
  });
}

const longPosition = positionTool("long");
const shortPosition = positionTool("short");

/* ------------------------------------------------------------------ forecast, projection */

const forecast = defineTool({
  id: "forecast",
  name: "Forecast",
  category: "measure",
  description: "Projects a possible future price movement.",
  creation: { kind: "points", count: 2 },
  styleCaps: { ...SHAPE_CAPS, text: true },
  defaultProps: EMPTY_PROPS,
  build(c) {
    const [a, b] = c.pts;
    const [p, q] = c.anchors;
    const up = q.price >= p.price;
    const col = up ? UP : DOWN;
    return compact([
      tintedBox(c, pt(b.x, a.y), pt(b.x + Math.max(40, Math.abs(b.x - a.x) * 0.25), b.y), up),
      seg(a, b, strokeOf(c, { color: col, style: "dashed" })),
      arrowHead(b, a, 9, col),
      badge(c, b.x + 6, b.y + (up ? -16 : 16), `${c.fmt.price(q.price)}  ${signed(c, q.price - p.price)} (${c.fmt.percent(pct(p.price, q.price))})\n${barCount(c)} bars, ${durationText(c)}`, { color: col, align: "left", size: 11 }),
      note(c, a.x + 4, a.y + 14, "Forecast (not a prediction of actual prices)", "#787b86", { size: 10 }),
    ]);
  },
});

const projection = defineTool({
  id: "projection",
  name: "Projection",
  category: "measure",
  description: "Projects price movement or chart structures into the future.",
  creation: { kind: "points", count: 3 },
  styleCaps: { ...SHAPE_CAPS, text: true },
  defaultProps: { showLabels: true },
  options: [{ key: "showLabels", label: "Show labels", type: "boolean" }],
  build(c) {
    // A->B is the move to copy; C is where the copy starts.
    const [a, b, start] = c.pts;
    if (!start) return [seg(a, b, strokeOf(c))];
    const [pa, pb, pc] = c.anchors;
    const end: Anchor = { time: pc.time + (pb.time - pa.time), price: pc.price + (pb.price - pa.price) };
    const e = pt(c.map.x(end.time), c.map.y(end.price));
    const dashStroke = strokeOf(c, { style: "dashed" });
    return compact([
      seg(a, b, strokeOf(c)),
      seg(start, e, dashStroke),
      arrowHead(e, start, 9, rgba(c.style.lineColor, c.style.lineOpacity)),
      seg(a, start, strokeOf(c, { width: 1, style: "dotted", opacity: 0.5 }), { hit: "none" }),
      c.props.showLabels && badge(c, e.x + 6, e.y, `${c.fmt.price(end.price)} (${c.fmt.percent(pct(pc.price, end.price))})`, { align: "left", size: 11 }),
    ]);
  },
});

/* ------------------------------------------------------------------ candle copies */

const CANDLE_UP = "#26a69a";
const CANDLE_DOWN = "#ef5350";

/**
 * Candles from the selected range [anchor0, anchor1], redrawn starting at the placement anchor.
 * Prices are shifted so the first close lands on the placement price. These are COPIES, labelled as such,
 * and never added to market data (Spec §13.10).
 */
function copiedCandles(c: BuildContext<{ flip: boolean }>, ghost: boolean, title: string): Shape[] {
  const t0 = Math.min(c.anchors[0].time, c.anchors[1].time);
  const t1 = Math.max(c.anchors[0].time, c.anchors[1].time);
  const i0 = c.data.lowerBound(t0);
  let i1 = c.data.lowerBound(t1);
  if (i1 >= c.data.count || c.data.times[i1] > t1) i1 -= 1;
  const out: Shape[] = [];
  const [a, b, place] = c.pts;

  // While placing, outline the source range.
  const src = rectPts(pt(Math.min(a.x, b.x), c.view.y0), pt(Math.max(a.x, b.x), c.view.y1));
  out.push({ type: "poly", pts: src, closed: true, fill: c.style.fillEnabled ? rgba(c.style.fillColor, c.style.fillOpacity * 0.5) : undefined, stroke: strokeOf(c, { width: 1, style: "dashed" }), hit: place ? "stroke" : "both" });
  if (!place || i1 < i0) return out;

  const pa = c.anchors[2];
  const base = c.data.close[i0];
  const sign = c.props.flip ? -1 : 1;
  const alpha = ghost ? 0.4 : 0.85;
  const interval = c.data.count > 1 ? c.data.times[c.data.count - 1] - c.data.times[c.data.count - 2] : 60;
  const barW = Math.max(1.5, Math.abs(c.map.x(pa.time + interval) - c.map.x(pa.time)) * 0.7);
  const px = (price: number) => c.map.y(pa.price + (price - base) * sign);

  for (let i = i0; i <= i1; i++) {
    const x = c.map.x(pa.time + (c.data.times[i] - c.data.times[i0]));
    const o = c.data.open[i], cl = c.data.close[i];
    const bull = (cl >= o) !== c.props.flip;
    const color = rgba(bull ? CANDLE_UP : CANDLE_DOWN, alpha);
    out.push({ type: "poly", pts: [pt(x, px(c.data.high[i])), pt(x, px(c.data.low[i]))], stroke: { color, width: 1, dash: [] }, hit: "none" });
    const yo = px(o), yc = px(cl);
    out.push({ type: "poly", pts: rectPts(pt(x - barW / 2, Math.min(yo, yc)), pt(x + barW / 2, Math.max(yo, yc) + 0.5)), closed: true, fill: color, hit: "fill" });
  }
  out.push(note(c, place.x, c.view.y0 + 12, `${title}: copy of past candles, not market data`, "#787b86", { size: 10 }));
  out.push(seg(lerp(a, b, 0.5), place, strokeOf(c, { width: 1, style: "dotted", opacity: 0.5 }), { hit: "none" }));
  return out;
}

const COPY_OPTIONS = [{ key: "flip", label: "Flip vertically", type: "boolean" as const }];

const barsPattern = defineTool({
  id: "bars-pattern",
  name: "Bars Pattern",
  category: "measure",
  description: "Copies and positions a selected historical candle pattern.",
  creation: { kind: "points", count: 3 },
  styleCaps: SHAPE_CAPS,
  defaultProps: { flip: false },
  options: COPY_OPTIONS,
  unbounded: true,
  build: (c) => copiedCandles(c, false, "Bars pattern"),
});

const ghostFeed = defineTool({
  id: "ghost-feed",
  name: "Ghost Feed",
  category: "measure",
  description: "Displays a visual projection of possible future price movement.",
  creation: { kind: "points", count: 3 },
  styleCaps: SHAPE_CAPS,
  defaultProps: { flip: false },
  options: COPY_OPTIONS,
  unbounded: true,
  build: (c) => copiedCandles(c, true, "Ghost feed"),
});

export const MEASURE_TOOLS = [
  priceRange, dateRange, dateAndPriceRange, longPosition, shortPosition, forecast, barsPattern, ghostFeed, projection,
];
