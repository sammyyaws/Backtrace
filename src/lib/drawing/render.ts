import type { Point, PolyShape, Shape, Stroke, TextShape } from "./types";

/**
 * Paints shapes on a Canvas 2D context (Spec §7.3). The same context type is used by the
 * chart library's primitives, so this works inside the chart without any library import.
 */

function applyStroke(ctx: CanvasRenderingContext2D, s: Stroke, round = false) {
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.setLineDash(s.dash);
  ctx.lineCap = round ? "round" : "butt";
  ctx.lineJoin = round ? "round" : "miter";
}

function tracePath(ctx: CanvasRenderingContext2D, pts: Point[], closed: boolean) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (closed) ctx.closePath();
}

function drawPoly(ctx: CanvasRenderingContext2D, s: PolyShape) {
  if (s.pts.length < 2) return;
  tracePath(ctx, s.pts, !!s.closed);
  if (s.fill && s.closed) {
    ctx.fillStyle = s.fill;
    ctx.fill();
  }
  if (s.stroke && s.stroke.width > 0) {
    applyStroke(ctx, s.stroke, s.round);
    ctx.stroke();
  }
}

export function fontOf(t: Pick<TextShape, "size" | "family" | "bold" | "italic">): string {
  return `${t.italic ? "italic " : ""}${t.bold ? "bold " : ""}${t.size}px ${t.family}`;
}

function drawText(ctx: CanvasRenderingContext2D, t: TextShape) {
  const lines = t.text.split("\n");
  ctx.font = fontOf(t);
  ctx.textBaseline = "top";
  const lineH = t.size * 1.25;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width), 0);
  const boxW = w + t.padding * 2;
  const boxH = lines.length * lineH + t.padding * 2;
  const x0 = t.align === "left" ? t.x : t.align === "center" ? t.x - boxW / 2 : t.x - boxW;
  const y0 = t.baseline === "top" ? t.y : t.baseline === "middle" ? t.y - boxH / 2 : t.y - boxH;

  if (t.bg) {
    ctx.fillStyle = t.bg;
    ctx.fillRect(x0, y0, boxW, boxH);
  }
  if (t.border) {
    applyStroke(ctx, t.border);
    ctx.strokeRect(x0, y0, boxW, boxH);
  }
  ctx.fillStyle = t.color;
  ctx.setLineDash([]);
  lines.forEach((line, i) => {
    const lw = ctx.measureText(line).width;
    const lx = t.align === "left" ? x0 + t.padding : t.align === "center" ? x0 + boxW / 2 - lw / 2 : x0 + boxW - t.padding - lw;
    const ly = y0 + t.padding + i * lineH + (lineH - t.size) / 2;
    ctx.fillText(line, lx, ly);
    if (t.underline) {
      ctx.fillRect(lx, ly + t.size * 1.05, lw, Math.max(1, t.size / 14));
    }
  });
}

export function renderShapes(ctx: CanvasRenderingContext2D, shapes: Shape[]): void {
  for (const s of shapes) {
    if (s.type === "poly") drawPoly(ctx, s);
    else drawText(ctx, s);
  }
}

/** Selection handle (a small ring) at an anchor. */
export function renderHandle(ctx: CanvasRenderingContext2D, p: Point, radius: number, color: string, fill: string, active = false) {
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(p.x, p.y, active ? radius + 1.5 : radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.stroke();
}
