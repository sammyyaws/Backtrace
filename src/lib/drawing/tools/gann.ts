import { rgba } from "../colors";
import { add, mul, norm, pt, sub } from "../geometry";
import type { BuildContext, Point, Shape } from "../types";
import { badge, defineTool, note, rectPts, seg, SHAPE_CAPS, strokeOf } from "./kit";

/** Gann tools (Drawing Tools Spec §2.6). */

const GANN_RATIOS = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
const GANN_COLORS = ["#787b86", "#f23645", "#ff9800", "#4caf50", "#089981", "#00bcd4", "#787b86"];

/** Grid of lines inside the rectangle spanned by two points, at the given 0..1 ratios. */
function gridInside(c: BuildContext<unknown>, a: Point, b: Point, ratios: number[], withColors: boolean): Shape[] {
  const out: Shape[] = [];
  ratios.forEach((r) => {
    const col = withColors ? GANN_COLORS[GANN_RATIOS.indexOf(r)] ?? c.style.lineColor : c.style.lineColor;
    const st = strokeOf(c, { color: col, width: 1, opacity: 0.8 });
    const x = a.x + (b.x - a.x) * r, y = a.y + (b.y - a.y) * r;
    out.push(seg(pt(x, a.y), pt(x, b.y), st, { hit: "none" }), seg(pt(a.x, y), pt(b.x, y), st, { hit: "none" }));
  });
  return out;
}

const gannBox = defineTool({
  id: "gann-box",
  name: "Gann Box",
  category: "gann",
  description: "Creates a Gann analysis box.",
  creation: { kind: "points", count: 2 },
  styleCaps: SHAPE_CAPS,
  defaultProps: { showDiagonals: true, showLabels: true },
  options: [
    { key: "showDiagonals", label: "Diagonals", type: "boolean" },
    { key: "showLabels", label: "Ratio labels", type: "boolean" },
  ],
  build(c) {
    const [a, b] = c.pts;
    const out: Shape[] = [{
      type: "poly", pts: rectPts(a, b), closed: true,
      fill: c.style.fillEnabled ? rgba(c.style.fillColor, c.style.fillOpacity) : undefined,
      stroke: strokeOf(c),
    }];
    out.push(...gridInside(c, a, b, GANN_RATIOS.slice(1, -1), true));
    if (c.props.showDiagonals) {
      const st = strokeOf(c, { width: 1 });
      out.push(seg(a, b, st), seg(pt(a.x, b.y), pt(b.x, a.y), st));
    }
    if (c.props.showLabels) {
      for (const r of GANN_RATIOS) {
        out.push(note(c, a.x + (b.x - a.x) * r, Math.min(a.y, b.y) - 8, String(r), c.style.lineColor, { align: "center" }));
        out.push(note(c, Math.min(a.x, b.x) - 4, a.y + (b.y - a.y) * r, String(r), c.style.lineColor, { align: "right" }));
      }
    }
    return out;
  },
});

/** Regular grid of `n` x `n` cells inside a square, optionally with the two diagonals. */
function squareGrid(c: BuildContext<unknown>, a: Point, side: Point, divisions: number, diagonals: boolean): Shape[] {
  const b = add(a, side);
  const out: Shape[] = [{
    type: "poly", pts: rectPts(a, b), closed: true,
    fill: c.style.fillEnabled ? rgba(c.style.fillColor, c.style.fillOpacity) : undefined,
    stroke: strokeOf(c),
  }];
  const st = strokeOf(c, { width: 1, opacity: 0.7 });
  for (let i = 1; i < divisions; i++) {
    const t = i / divisions;
    out.push(seg(pt(a.x + side.x * t, a.y), pt(a.x + side.x * t, b.y), st, { hit: "none" }));
    out.push(seg(pt(a.x, a.y + side.y * t), pt(b.x, a.y + side.y * t), st, { hit: "none" }));
  }
  if (diagonals) out.push(seg(a, b, strokeOf(c, { width: 1 })), seg(pt(a.x, b.y), pt(b.x, a.y), strokeOf(c, { width: 1 })));
  return out;
}

const gannSquareFixed = defineTool({
  id: "gann-square-fixed",
  name: "Gann Square Fixed",
  category: "gann",
  description: "Creates a fixed Gann square.",
  creation: { kind: "points", count: 2 },
  styleCaps: SHAPE_CAPS,
  defaultProps: { divisions: 8, diagonals: true },
  options: [
    { key: "divisions", label: "Divisions", type: "number", min: 2, max: 24, step: 1 },
    { key: "diagonals", label: "Diagonals", type: "boolean" },
  ],
  build(c) {
    // Fixed: always a true square on screen, sized by the longer drag direction.
    const [a, b] = c.pts;
    const s = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    return squareGrid(c, a, pt(Math.sign(b.x - a.x || 1) * s, Math.sign(b.y - a.y || 1) * s), Math.round(c.props.divisions), c.props.diagonals);
  },
});

const gannSquare = defineTool({
  id: "gann-square",
  name: "Gann Square",
  category: "gann",
  description: "Creates a configurable Gann square.",
  creation: { kind: "points", count: 2 },
  styleCaps: SHAPE_CAPS,
  defaultProps: { columns: 8, rows: 8, diagonals: true },
  options: [
    { key: "columns", label: "Columns", type: "number", min: 1, max: 24, step: 1 },
    { key: "rows", label: "Rows", type: "number", min: 1, max: 24, step: 1 },
    { key: "diagonals", label: "Diagonals", type: "boolean" },
  ],
  build(c) {
    // Free rectangle (price and time scale independently) with its own column/row counts.
    const [a, b] = c.pts;
    const out: Shape[] = [{
      type: "poly", pts: rectPts(a, b), closed: true,
      fill: c.style.fillEnabled ? rgba(c.style.fillColor, c.style.fillOpacity) : undefined,
      stroke: strokeOf(c),
    }];
    const st = strokeOf(c, { width: 1, opacity: 0.7 });
    for (let i = 1; i < c.props.columns; i++) out.push(seg(pt(a.x + ((b.x - a.x) * i) / c.props.columns, a.y), pt(a.x + ((b.x - a.x) * i) / c.props.columns, b.y), st, { hit: "none" }));
    for (let i = 1; i < c.props.rows; i++) out.push(seg(pt(a.x, a.y + ((b.y - a.y) * i) / c.props.rows), pt(b.x, a.y + ((b.y - a.y) * i) / c.props.rows), st, { hit: "none" }));
    if (c.props.diagonals) out.push(seg(a, b, strokeOf(c, { width: 1 })), seg(pt(a.x, b.y), pt(b.x, a.y), strokeOf(c, { width: 1 })));
    return out;
  },
});

/** Gann angles as [price units, time units] (e.g. 1x2 rises 1 unit while 2 bars pass). */
const GANN_ANGLES: [number, number][] = [[8, 1], [4, 1], [3, 1], [2, 1], [1, 1], [1, 2], [1, 3], [1, 4], [1, 8]];
const ANGLE_COLORS = ["#9c27b0", "#2962ff", "#00bcd4", "#089981", "#f23645", "#ff9800", "#ffeb3b", "#787b86", "#b2b5be"];

const gannFan = defineTool({
  id: "gann-fan",
  name: "Gann Fan",
  category: "gann",
  description: "Displays Gann angle lines.",
  creation: { kind: "points", count: 2 },
  styleCaps: { ...SHAPE_CAPS, fill: false, text: true },
  defaultProps: { showLabels: true },
  options: [{ key: "showLabels", label: "Angle labels", type: "boolean" }],
  unbounded: true,
  build(c) {
    // The second point defines the 1x1 line; other angles are steeper or flatter versions of it.
    const [o, one] = c.pts;
    const d = sub(one, o);
    if (d.x === 0) return [];
    const reach = Math.hypot(c.view.x1 - c.view.x0, c.view.y1 - c.view.y0) * 2;
    const out: Shape[] = [];
    GANN_ANGLES.forEach(([p, t], i) => {
      // Price multiplies the vertical step, time multiplies the horizontal step.
      const dir = norm(pt(d.x * t, d.y * p));
      const end = add(o, mul(dir, reach * Math.sign(d.x * dir.x || 1)));
      out.push(seg(o, end, strokeOf(c, { color: ANGLE_COLORS[i], width: p === 1 && t === 1 ? c.style.lineWidth : Math.max(1, c.style.lineWidth - 1) })));
      if (c.props.showLabels) {
        const at = add(o, mul(dir, 120 * Math.sign(d.x * dir.x || 1)));
        out.push(badge(c, at.x, at.y, `${p}x${t}`, { color: ANGLE_COLORS[i], size: 10 }));
      }
    });
    return out;
  },
});

/** Positions of the numbers 1..n*n of a Gann Square of Nine (spiral from the centre), as [col,row] offsets. */
function spiralOffsets(count: number): [number, number][] {
  const out: [number, number][] = [[0, 0]];
  let x = 0, y = 0, step = 1;
  const dirs: [number, number][] = [[1, 0], [0, -1], [-1, 0], [0, 1]]; // right, up, left, down
  let d = 0;
  while (out.length < count) {
    for (let rep = 0; rep < 2 && out.length < count; rep++) {
      for (let s = 0; s < step && out.length < count; s++) {
        x += dirs[d][0]; y += dirs[d][1];
        out.push([x, y]);
      }
      d = (d + 1) % 4;
    }
    step++;
  }
  return out;
}

const gannSquare9 = defineTool({
  id: "gann-square-9",
  name: "Gann Square 9",
  category: "gann",
  description: "Provides a Square of Nine analysis tool.",
  creation: { kind: "points", count: 2 },
  styleCaps: { ...SHAPE_CAPS, text: true },
  defaultStyle: { fontSize: 11 },
  defaultProps: { rings: 4, startNumber: 1, showNumbers: true },
  options: [
    { key: "rings", label: "Rings around centre", type: "number", min: 1, max: 6, step: 1 },
    { key: "startNumber", label: "Centre number", type: "number", min: 0, max: 100000, step: 1 },
    { key: "showNumbers", label: "Show numbers", type: "boolean" },
  ],
  build(c) {
    // First point = centre of the spiral; the second point sets how far the grid reaches.
    const [centre, edge] = c.pts;
    const n = Math.round(c.props.rings);
    // The second point marks the outer edge, so the whole grid fits inside the dragged distance.
    const cell = Math.max(10, Math.max(Math.abs(edge.x - centre.x), Math.abs(edge.y - centre.y)) / (n + 0.5));
    const size = 2 * n + 1;
    const half = (size * cell) / 2;
    const a = pt(centre.x - half, centre.y - half), b = pt(centre.x + half, centre.y + half);
    const out: Shape[] = [{
      type: "poly", pts: rectPts(a, b), closed: true,
      fill: c.style.fillEnabled ? rgba(c.style.fillColor, c.style.fillOpacity * 0.5) : undefined,
      stroke: strokeOf(c),
    }];
    const grid = strokeOf(c, { width: 1, opacity: 0.45 });
    for (let i = 1; i < size; i++) {
      out.push(seg(pt(a.x + i * cell, a.y), pt(a.x + i * cell, b.y), grid, { hit: "none" }));
      out.push(seg(pt(a.x, a.y + i * cell), pt(b.x, a.y + i * cell), grid, { hit: "none" }));
    }
    // The cardinal and diagonal "crosses" are where Square of Nine analysis looks for support and resistance.
    const cross = strokeOf(c, { width: 1.5 });
    out.push(seg(pt(a.x, centre.y), pt(b.x, centre.y), cross), seg(pt(centre.x, a.y), pt(centre.x, b.y), cross), seg(a, b, cross), seg(pt(a.x, b.y), pt(b.x, a.y), cross));
    if (c.props.showNumbers && cell >= 16) {
      spiralOffsets(size * size).forEach(([dx, dy], i) => {
        out.push(note(c, centre.x + dx * cell, centre.y + dy * cell, String(c.props.startNumber + i), c.style.textColor, { align: "center", size: Math.min(c.style.fontSize, cell * 0.4) }));
      });
    }
    return out;
  },
});

export const GANN_TOOLS = [gannBox, gannSquareFixed, gannSquare, gannFan, gannSquare9];
