import { contrastText, rgba } from "../colors";
import { ellipsePoints, norm, pt, sub, add, mul } from "../geometry";
import type { BuildContext, Point, Shape } from "../types";
import { badge, compact, defineTool, label, seg, strokeOf, TEXT_CAPS, NO_CAPS_TEXT } from "./kit";

/** Text and annotation tools (Drawing Tools Spec §2.9). */

const TEXT_OPT = { key: "text", label: "Text", type: "text" as const, multiline: true };
const markerFill = (c: BuildContext<unknown>) => rgba(c.style.lineColor, c.style.lineOpacity);

/** Emoji offered in the editor. */
export const EMOJI_CHOICES = ["😀", "🔥", "🚀", "📈", "📉", "💰", "⚠️", "✅", "❌", "👀", "🎯", "⭐", "💎", "🐂", "🐻"];

const text = defineTool({
  id: "text",
  name: "Text",
  category: "annotations",
  description: "Adds text directly to the chart.",
  creation: { kind: "points", count: 1 },
  styleCaps: TEXT_CAPS,
  defaultStyle: { bgEnabled: false },
  defaultProps: { text: "Text" },
  options: [TEXT_OPT],
  shortcut: "Alt+X",
  build: (c) => [label(c, c.pts[0].x, c.pts[0].y, c.props.text || " ", { baseline: "middle" })],
});

const anchoredText = defineTool({
  id: "anchored-text",
  name: "Anchored Text",
  category: "annotations",
  description: "Adds text attached to a specific time and price coordinate.",
  creation: { kind: "points", count: 1 },
  styleCaps: TEXT_CAPS,
  defaultStyle: { bgEnabled: true, textAlign: "center" },
  defaultProps: { text: "Text", offsetX: 0, offsetY: -36 },
  options: [TEXT_OPT, { key: "offsetY", label: "Vertical offset (px)", type: "number", min: -300, max: 300, step: 4 }],
  build(c) {
    // A dot marks the exact time/price; the text floats beside it joined by a thin leader line.
    const p = c.pts[0];
    const at = pt(p.x + c.props.offsetX, p.y + c.props.offsetY);
    return [
      seg(p, at, strokeOf(c, { width: 1 }), { hit: "none" }),
      { type: "poly", pts: ellipsePoints(p, 3.5, 3.5, 0, 0, Math.PI * 2, 16), closed: true, fill: markerFill(c), hit: "fill" },
      label(c, at.x, at.y, c.props.text || " ", { baseline: "bottom", align: "center" }),
    ];
  },
});

const noteTool = defineTool({
  id: "note",
  name: "Note",
  category: "annotations",
  description: "Adds a note to a chart location.",
  creation: { kind: "points", count: 1 },
  styleCaps: TEXT_CAPS,
  defaultStyle: { bgEnabled: true, bgColor: "#ffeb3b", bgOpacity: 1, textColor: "#131722", padding: 8, borderEnabled: false },
  defaultProps: { text: "Note" },
  options: [TEXT_OPT],
  build: (c) => [label(c, c.pts[0].x, c.pts[0].y, c.props.text || " ", { baseline: "top" })],
});

const callout = defineTool({
  id: "callout",
  name: "Callout",
  category: "annotations",
  description: "Adds a labelled callout with a pointer.",
  creation: { kind: "points", count: 2 },
  styleCaps: TEXT_CAPS,
  defaultStyle: { bgEnabled: true, textAlign: "left", padding: 6 },
  defaultProps: { text: "Callout" },
  options: [TEXT_OPT],
  build(c) {
    // First point is what the callout refers to; the second is where the text box sits.
    const [target, box] = c.pts;
    const dir = norm(sub(target, box));
    const side = pt(-dir.y * 6, dir.x * 6);
    const base = add(box, mul(dir, 10));
    return [
      { type: "poly", pts: [target, add(base, side), sub(base, side)], closed: true, fill: markerFill(c), stroke: strokeOf(c, { width: 1 }), hit: "both" },
      label(c, box.x, box.y, c.props.text || " ", { baseline: "middle", align: "center" }),
    ];
  },
});

const priceLabel = defineTool({
  id: "price-label",
  name: "Price Label",
  category: "annotations",
  description: "Displays a label at a selected price level.",
  creation: { kind: "points", count: 1 },
  styleCaps: { ...TEXT_CAPS, text: true },
  defaultProps: { showPrice: true },
  options: [{ key: "showPrice", label: "Show price", type: "boolean" }],
  build(c) {
    const p = c.pts[0];
    const txt = c.fmt.price(c.anchors[0].price);
    return [
      seg(pt(p.x - 8, p.y), p, strokeOf(c, { width: 1 }), { hit: "none" }),
      badge(c, p.x - 10, p.y, c.props.showPrice ? txt : "", { align: "right", color: c.style.lineColor, size: 12, hit: true }),
    ].filter((s) => !(s.type === "text" && s.text === ""));
  },
});

const priceNote = defineTool({
  id: "price-note",
  name: "Price Note",
  category: "annotations",
  description: "Adds a note associated with a price level.",
  creation: { kind: "points", count: 1 },
  styleCaps: TEXT_CAPS,
  defaultStyle: { bgEnabled: true, textAlign: "left" },
  defaultProps: { text: "Note" },
  options: [TEXT_OPT],
  unbounded: true,
  build(c) {
    const p = c.pts[0];
    return [
      seg(pt(c.view.x0, p.y), pt(c.view.x1, p.y), strokeOf(c, { style: "dotted" })),
      label(c, p.x, p.y - 4, `${c.fmt.price(c.anchors[0].price)}  ${c.props.text}`, { baseline: "bottom" }),
    ];
  },
});

const signpost = defineTool({
  id: "signpost",
  name: "Signpost",
  category: "annotations",
  description: "Displays a labelled directional marker.",
  creation: { kind: "points", count: 1 },
  styleCaps: TEXT_CAPS,
  defaultStyle: { bgEnabled: true, textAlign: "center", padding: 6 },
  defaultProps: { text: "Sign", direction: "right" },
  options: [
    TEXT_OPT,
    { key: "direction", label: "Direction", type: "select", choices: ["up", "down", "left", "right"].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) },
  ],
  build(c) {
    // A short post planted at the anchor with a sign on top; the sign ends in an arrow point.
    const p = c.pts[0];
    const top = pt(p.x, p.y - 34);
    const w = Math.max(40, (c.props.text.length || 1) * c.style.fontSize * 0.6 + 24), h = c.style.fontSize + 16;
    const dir = c.props.direction as string;
    const x0 = top.x - w / 2, x1 = top.x + w / 2, y0 = top.y - h / 2, y1 = top.y + h / 2, t = 10;
    const body: Point[] =
      dir === "left" ? [pt(x0 - t, top.y), pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]
      : dir === "up" ? [pt(top.x, y0 - t), pt(x1, y0), pt(x1, y1), pt(x0, y1), pt(x0, y0)]
      : dir === "down" ? [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(top.x, y1 + t), pt(x0, y1)]
      : [pt(x0, y0), pt(x1, y0), pt(x1 + t, top.y), pt(x1, y1), pt(x0, y1)];
    return [
      seg(p, pt(p.x, y1), strokeOf(c)),
      { type: "poly", pts: body, closed: true, fill: markerFill(c), stroke: strokeOf(c, { width: 1 }) },
      label(c, top.x, top.y, c.props.text || " ", { baseline: "middle", align: "center", bg: undefined, border: undefined, color: contrastText(c.style.lineColor) }),
    ];
  },
});

const flagMark = defineTool({
  id: "flag-mark",
  name: "Flag Mark",
  category: "annotations",
  description: "Places a flag marker on the chart.",
  creation: { kind: "points", count: 1 },
  styleCaps: { ...TEXT_CAPS, text: false },
  defaultProps: {} as Record<string, never>,
  build(c) {
    const p = c.pts[0];
    const top = pt(p.x, p.y - 30);
    return [
      seg(p, top, strokeOf(c, { width: 2 })),
      { type: "poly", pts: [top, pt(top.x + 22, top.y + 6), pt(top.x + 14, top.y + 11), pt(top.x + 22, top.y + 16), pt(top.x, top.y + 16)], closed: true, fill: markerFill(c), stroke: strokeOf(c, { width: 1 }) },
    ];
  },
});

const arrowMarker = defineTool({
  id: "arrow-marker",
  name: "Arrow Marker",
  category: "annotations",
  description: "Places an arrow at a selected location.",
  creation: { kind: "points", count: 1 },
  styleCaps: { ...NO_CAPS_TEXT, line: true },
  defaultProps: { direction: "up" },
  options: [
    { key: "direction", label: "Direction", type: "select", choices: [{ value: "up", label: "Up" }, { value: "down", label: "Down" }] },
  ],
  build(c) {
    // A solid block arrow whose TIP is exactly on the anchor.
    const p = c.pts[0];
    const s = c.props.direction === "down" ? -1 : 1; // up arrow points to smaller y
    const pts = [
      pt(p.x, p.y),
      pt(p.x + 11, p.y + 12 * s),
      pt(p.x + 4, p.y + 12 * s),
      pt(p.x + 4, p.y + 30 * s),
      pt(p.x - 4, p.y + 30 * s),
      pt(p.x - 4, p.y + 12 * s),
      pt(p.x - 11, p.y + 12 * s),
    ];
    return [{ type: "poly", pts, closed: true, fill: markerFill(c), stroke: strokeOf(c, { width: 1 }) }];
  },
});

const pin = defineTool({
  id: "pin",
  name: "Pin",
  category: "annotations",
  description: "Places a pin-style marker.",
  creation: { kind: "points", count: 1 },
  styleCaps: TEXT_CAPS,
  defaultStyle: { bgEnabled: true, textAlign: "center" },
  defaultProps: { text: "" },
  options: [{ key: "text", label: "Text (optional)", type: "text" }],
  build(c) {
    // Teardrop: a round head with its point on the anchor.
    const p = c.pts[0];
    const r = 9, headC = pt(p.x, p.y - 22);
    const head = ellipsePoints(headC, r, r, 0, -Math.PI * 0.82 + Math.PI / 2 * 0, Math.PI * 0.82 + Math.PI, 28);
    return compact([
      { type: "poly", pts: [p, ...head], closed: true, fill: markerFill(c), stroke: strokeOf(c, { width: 1 }) } as Shape,
      { type: "poly", pts: ellipsePoints(headC, 3, 3, 0, 0, Math.PI * 2, 12), closed: true, fill: "rgba(255,255,255,0.9)", hit: "none" } as Shape,
      c.props.text && label(c, headC.x, headC.y - r - 4, c.props.text, { baseline: "bottom", align: "center" }),
    ]);
  },
});

const emoji = defineTool({
  id: "emoji",
  name: "Emoji",
  category: "annotations",
  description: "Places an emoji on the chart.",
  creation: { kind: "points", count: 1 },
  styleCaps: { ...NO_CAPS_TEXT, text: true },
  defaultStyle: { fontSize: 28 },
  defaultProps: { emoji: "🔥" },
  options: [{ key: "emoji", label: "Emoji", type: "select", choices: EMOJI_CHOICES.map((e) => ({ value: e, label: e })) }],
  build: (c) => [label(c, c.pts[0].x, c.pts[0].y, c.props.emoji, { align: "center", baseline: "middle", bg: undefined, border: undefined, padding: 2, size: c.style.fontSize })],
});

export const ANNOTATION_TOOLS = [
  text, anchoredText, noteTool, callout, priceLabel, priceNote, signpost, flagMark, arrowMarker, pin, emoji,
];
