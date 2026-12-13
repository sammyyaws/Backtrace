import { bounds, distToPolyline, growRect, pointInPolygon, rectContains, rectsOverlap } from "./geometry";
import type { Point, PolyShape, Rect, Shape, TextShape } from "./types";

/** Rough text box used for hit-testing and bounds (rendering measures exactly). */
export function textBox(t: TextShape): Rect {
  const lines = t.text.split("\n");
  const widest = Math.max(...lines.map((l) => l.length), 1);
  const w = widest * t.size * 0.6 + t.padding * 2;
  const h = lines.length * t.size * 1.25 + t.padding * 2;
  const x0 = t.align === "left" ? t.x : t.align === "center" ? t.x - w / 2 : t.x - w;
  const y0 = t.baseline === "top" ? t.y : t.baseline === "middle" ? t.y - h / 2 : t.y - h;
  return { x0, y0, x1: x0 + w, y1: y0 + h };
}

export function shapeBounds(s: Shape): Rect {
  return s.type === "poly" ? bounds(s.pts) : textBox(s);
}

export function shapesBounds(shapes: Shape[]): Rect | null {
  let out: Rect | null = null;
  for (const s of shapes) {
    const b = shapeBounds(s);
    if (![b.x0, b.y0, b.x1, b.y1].every(Number.isFinite)) continue;
    out = out
      ? { x0: Math.min(out.x0, b.x0), y0: Math.min(out.y0, b.y0), x1: Math.max(out.x1, b.x1), y1: Math.max(out.y1, b.y1) }
      : b;
  }
  return out;
}

function hitPoly(s: PolyShape, p: Point, tol: number): boolean {
  const mode = s.hit ?? "both";
  if (mode === "none") return false;
  if ((mode === "stroke" || mode === "both") && s.stroke && distToPolyline(p, s.pts, s.closed) <= tol + s.stroke.width / 2) return true;
  if ((mode === "fill" || mode === "both") && s.fill && s.pts.length >= 3 && pointInPolygon(p, s.pts)) return true;
  return false;
}

/** Whether point p (pixels) touches the shape. `tol` is the grab distance around strokes. */
export function hitShape(s: Shape, p: Point, tol: number): boolean {
  if (s.type === "poly") return hitPoly(s, p, tol);
  return s.hit !== false && rectContains(growRect(textBox(s), tol / 2), p);
}

export const hitShapes = (shapes: Shape[], p: Point, tol: number) => shapes.some((s) => hitShape(s, p, tol));

/** Whether the shapes touch a selection rectangle (marquee select). */
export function shapesIntersectRect(shapes: Shape[], r: Rect): boolean {
  return shapes.some((s) => {
    if (s.type === "text") return s.hit !== false && rectsOverlap(textBox(s), r);
    if (s.hit === "none") return false;
    if (s.pts.some((p) => rectContains(r, p))) return true;
    // A long segment can cross the rectangle without any vertex inside it: sample along edges.
    for (let i = 0; i < s.pts.length - 1 + (s.closed ? 1 : 0); i++) {
      const a = s.pts[i], b = s.pts[(i + 1) % s.pts.length];
      for (let t = 0.1; t < 1; t += 0.1) if (rectContains(r, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) return true;
    }
    return false;
  });
}

/** True if every coordinate in the shapes is a finite number. */
export function shapesAreFinite(shapes: Shape[]): boolean {
  return shapes.every((s) =>
    s.type === "poly"
      ? s.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      : Number.isFinite(s.x) && Number.isFinite(s.y),
  );
}
