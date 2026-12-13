import type { Point, Rect } from "./types";

/** Plain 2D geometry used by every tool. No state, no chart or DOM access. */

export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
export const len = (a: Point) => Math.hypot(a.x, a.y);
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const mid = (a: Point, b: Point): Point => lerp(a, b, 0.5);
export const pt = (x: number, y: number): Point => ({ x, y });

/** Unit vector, or (0,0) for a zero vector. */
export function norm(a: Point): Point {
  const l = len(a);
  return l === 0 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
}

export const perp = (a: Point): Point => ({ x: -a.y, y: a.x });

/** Rotate p around c by `angle` radians. */
export function rotate(p: Point, c: Point, angle: number): Point {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const dx = p.x - c.x, dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return dist(p, { x: a.x + ab.x * t, y: a.y + ab.y * t });
}

export function distToPolyline(p: Point, pts: Point[], closed = false): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return dist(p, pts[0]);
  let best = Infinity;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) best = Math.min(best, distToSegment(p, pts[i], pts[(i + 1) % pts.length]));
  return best;
}

/** Ray casting. */
export function pointInPolygon(p: Point, pts: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Intersection of the infinite lines a1-a2 and b1-b2, or null if parallel. */
export function lineIntersection(a1: Point, a2: Point, b1: Point, b2: Point): Point | null {
  const r = sub(a2, a1), s = sub(b2, b1);
  const denom = cross(r, s);
  if (Math.abs(denom) < 1e-9) return null;
  const t = cross(sub(b1, a1), s) / denom;
  return { x: a1.x + r.x * t, y: a1.y + r.y * t };
}

export function bounds(pts: Point[]): Rect {
  if (pts.length === 0) return { x0: 0, y0: 0, x1: 0, y1: 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}

export const rectsOverlap = (a: Rect, b: Rect) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
export const rectContains = (r: Rect, p: Point) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
export const growRect = (r: Rect, k: number): Rect => ({ x0: r.x0 - k, y0: r.y0 - k, x1: r.x1 + k, y1: r.y1 + k });

/**
 * The part of the line through a and b that should be drawn.
 * Without extension that is the segment a-b. With extension the line continues past a
 * (extendLeft) and/or b (extendRight), clipped to `view` so numbers stay small.
 */
export function lineSpan(a: Point, b: Point, extendLeft: boolean, extendRight: boolean, view: Rect): [Point, Point] {
  if (!extendLeft && !extendRight) return [a, b];
  const d = sub(b, a);
  if (d.x === 0 && d.y === 0) return [a, b];
  let t0 = extendLeft ? -Infinity : 0;
  let t1 = extendRight ? Infinity : 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  // Pad the view so clipped ends fall just outside it.
  const v = growRect(view, 4);
  if (!(clip(-d.x, a.x - v.x0) && clip(d.x, v.x1 - a.x) && clip(-d.y, a.y - v.y0) && clip(d.y, v.y1 - a.y)) || t0 > t1) {
    return [a, b]; // the extension misses the view entirely; draw the plain segment
  }
  if (!Number.isFinite(t0)) t0 = 0;
  if (!Number.isFinite(t1)) t1 = 1;
  return [
    { x: a.x + d.x * t0, y: a.y + d.y * t0 },
    { x: a.x + d.x * t1, y: a.y + d.y * t1 },
  ];
}

/** Points along an elliptical arc from angle a0 to a1 (radians). */
export function ellipsePoints(c: Point, rx: number, ry: number, rot = 0, a0 = 0, a1 = Math.PI * 2, steps = 72): Point[] {
  const out: Point[] = [];
  const n = Math.max(2, Math.ceil((steps * Math.abs(a1 - a0)) / (Math.PI * 2)));
  const cos = Math.cos(rot), sin = Math.sin(rot);
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    const x = rx * Math.cos(a), y = ry * Math.sin(a);
    out.push({ x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos });
  }
  return out;
}

/** The circle through three points, or null if they are collinear. */
export function circleFrom3(a: Point, b: Point, c: Point): { c: Point; r: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  const ux = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const uy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  const centre = { x: ux, y: uy };
  return { c: centre, r: dist(centre, a) };
}

/** Quadratic Bezier flattened to points. */
export function quadBezier(p0: Point, cp: Point, p1: Point, steps = 40): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    out.push({ x: u * u * p0.x + 2 * u * t * cp.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * cp.y + t * t * p1.y });
  }
  return out;
}

/** Drop points closer than `minDist` to the previous kept point (keeps brush strokes light). */
export function thin(pts: Point[], minDist: number): Point[] {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) if (dist(pts[i], out[out.length - 1]) >= minDist) out.push(pts[i]);
  out.push(pts[pts.length - 1]);
  return out;
}

/** Least-squares line through values at x = 0..n-1, plus the standard deviation of the residuals. */
export function regression(values: ArrayLike<number>): { slope: number; intercept: number; stdev: number } {
  const n = values.length;
  if (n < 2) return { slope: 0, intercept: n === 1 ? values[0] : 0, stdev: 0 };
  let sx = 0, sy = 0, sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) {
    sx += i; sy += values[i]; sxy += i * values[i]; sxx += i * i;
  }
  const denom = n * sxx - sx * sx;
  const slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  let ss = 0;
  for (let i = 0; i < n; i++) ss += (values[i] - (intercept + slope * i)) ** 2;
  return { slope, intercept, stdev: Math.sqrt(ss / n) };
}

/** True when every number is finite (tools run this on their output in tests and at runtime). */
export const isFinitePoint = (p: Point) => Number.isFinite(p.x) && Number.isFinite(p.y);
