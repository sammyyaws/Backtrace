import type { IChartApi, IPanePrimitive, IPrimitivePaneRenderer, ISeriesApi, PaneAttachedParameter, SeriesType, Time } from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";
import { rgba } from "@/lib/drawing/colors";
import { colorOf, isFinished, isShown, labelOf, type PAObject, type PriceActionSettings, type StoreData } from "@/lib/priceaction";

/**
 * Price Action Engine — Layer 4: the renderer (Price Action SRS §18).
 *
 * One pane primitive on the price pane draws every detected object from the engine's store:
 *   zones (FVG, order blocks, supply/demand)  rectangles + a small label
 *   BOS / CHoCH                              a line from the broken swing to the breakout candle
 *   liquidity, S/R, period levels, opens     horizontal lines + a label at their right end
 *   sessions                                 a soft background band + the session's range box
 *   swings, sweeps, patterns, session events text markers above/below candles
 * Objects still running extend to the right edge; finished ones stop where they ended.
 * Developing objects (from the forming candle) are drawn dashed and faded.
 *
 * It only READS detection results (SRS §2.3: the renderer never calculates market structure), and it
 * is completely separate from the Drawing Engine: detected objects are not drawings (SRS §18.5).
 *
 * `objectAt()` uses the same geometry as the drawing, so clicking what you see opens its details.
 */

export interface OverlaySource {
  store(): StoreData | null;
  settings(): PriceActionSettings;
  series(): ISeriesApi<SeriesType, Time> | null;
  /** Colour for emphasised labels (the theme's --color-chart-label). */
  labelColor(): string;
}

type Box = { x1: number; x2: number; y1: number; y2: number };
interface Drawn { obj: PAObject; kind: "rect" | "line" | "text"; box: Box }

/** Kinds limited to the newest `maxLive` live objects on screen. */
const CAPPED: ReadonlySet<PAObject["kind"]> = new Set(["fvg", "orderblock", "zone", "liquidity", "sr"]);

const FONT = "10px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

export class PriceActionOverlay implements IPanePrimitive<Time> {
  private chart: IChartApi | null = null;
  private request: (() => void) | null = null;
  /** What was drawn last frame, for hit-testing. */
  private drawn: Drawn[] = [];
  private highlighted: string | null = null;

  constructor(private readonly src: OverlaySource) {}

  attached(p: PaneAttachedParameter<Time>) {
    this.chart = p.chart;
    this.request = p.requestUpdate;
  }
  detached() {
    this.chart = null;
    this.request = null;
  }
  update() {
    this.request?.();
  }
  highlight(id: string | null) {
    this.highlighted = id;
    this.update();
  }

  paneViews() {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: CanvasRenderingTarget2D) => target.useMediaCoordinateSpace(({ context, mediaSize }) => this.paint(context, mediaSize.width, mediaSize.height, "top")),
      drawBackground: (target: CanvasRenderingTarget2D) => target.useMediaCoordinateSpace(({ context, mediaSize }) => this.paint(context, mediaSize.width, mediaSize.height, "back")),
    };
    return [{ zOrder: () => "normal" as const, renderer: () => renderer }];
  }

  /** The object under a point (topmost first: markers, then lines, then zones). */
  objectAt(x: number, y: number): PAObject | null {
    const pad = 4;
    const inside = (b: Box, p: number) => x >= Math.min(b.x1, b.x2) - p && x <= Math.max(b.x1, b.x2) + p && y >= Math.min(b.y1, b.y2) - p && y <= Math.max(b.y1, b.y2) + p;
    for (const kind of ["text", "line", "rect"] as const) {
      for (let i = this.drawn.length - 1; i >= 0; i--) {
        const d = this.drawn[i];
        if (d.kind === kind && inside(d.box, kind === "rect" ? 0 : pad)) return d.obj;
      }
    }
    return null;
  }

  /**
   * Two passes per frame: "back" (under the candles: session bands, zones) and "top" (over them:
   * lines, labels, markers).
   */
  private paint(ctx: CanvasRenderingContext2D, width: number, height: number, pass: "back" | "top") {
    const store = this.src.store();
    const series = this.src.series();
    const settings = this.src.settings();
    if (pass === "back") this.drawn = [];
    if (!this.chart || !store || !series || !settings.enabled) return;
    const ts = this.chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const from = Math.floor(range.from) - 1, to = Math.ceil(range.to) + 1;
    const x = (i: number) => ts.logicalToCoordinate(i as never) ?? NaN;
    const y = (p: number) => series.priceToCoordinate(p) ?? NaN;
    const spacing = Math.max(1, x(1) - x(0) || 6);
    ctx.font = FONT;
    ctx.textBaseline = "middle";
    // Dense per-candle markers (internal swings, patterns) are unreadable when candles are very narrow.
    const markers = spacing >= 4;
    const allowed = this.newestLive(store, settings);

    for (const id of store.order) {
      const o = store.objects[id];
      // The selected object is always drawn, even if a filter would hide it.
      if (o.id !== this.highlighted) {
        if (!isShown(o, settings)) continue;
        if (CAPPED.has(o.kind) && !isFinished(o) && !o.developing && !allowed.has(o.id)) continue;
        // External swings are few and always readable; the dense markers need room.
        const dense = (o.kind === "swing" && o.meta.scope !== "external") || o.kind === "pattern" || o.kind === "session-event";
        if (!markers && dense) continue;
      }
      const end = o.endIndex ?? Infinity;
      if (end < from || o.createdIndex > to) continue; // off screen
      const color = colorOf(o);
      const faded = isFinished(o) || o.status === "archived";
      const alpha = o.developing ? 0.5 : faded ? 0.45 : 1;
      const dashed = !!o.developing || o.status === "candidate";
      const hi = this.highlighted === o.id;
      const x1 = x(o.createdIndex);
      const x2 = o.endIndex !== undefined ? x(o.endIndex) + spacing / 2 : width;

      switch (o.kind) {
        case "session": {
          if (pass === "back") {
            ctx.fillStyle = rgba(color, 0.06 * alpha);
            ctx.fillRect(x1 - spacing / 2, 0, x2 - x1 + spacing / 2, height);
            this.rect(ctx, x1 - spacing / 2, y(o.upper!), x2, y(o.lower!), color, 0, 0.6 * alpha, true, hi);
            this.drawn.push({ obj: o, kind: "rect", box: { x1: x1 - spacing / 2, x2, y1: y(o.upper!), y2: y(o.lower!) } });
          } else this.text(ctx, labelOf(o), x1, y(o.upper!) - 7, color, alpha, "left", o);
          break;
        }
        case "fvg":
        case "orderblock":
        case "zone": {
          const y1 = y(o.upper!), y2 = y(o.lower!);
          if (pass === "back") {
            const fill = o.kind === "fvg" ? 0.22 : 0.16;
            this.rect(ctx, x1 - spacing / 2, y1, x2, y2, color, fill * alpha, 0.8 * alpha, dashed, hi);
            this.drawn.push({ obj: o, kind: "rect", box: { x1: x1 - spacing / 2, x2, y1, y2 } });
          } else this.text(ctx, labelOf(o), x1 + 2, (y1 + y2) / 2, color, alpha, "left", o, true);
          break;
        }
        case "bos":
        case "choch": {
          if (pass !== "top") break;
          const yy = y(o.price);
          const external = o.meta.scope === "external";
          this.line(ctx, x1, x(o.confirmedIndex), yy, color, alpha, external ? 1.5 : 1, external ? [] : [4, 3], hi);
          this.drawn.push({ obj: o, kind: "line", box: { x1, x2: x(o.confirmedIndex), y1: yy, y2: yy } });
          const label = external ? labelOf(o) : `${labelOf(o)}·i`;
          this.text(ctx, label, (x1 + x(o.confirmedIndex)) / 2, yy + (o.direction === "bullish" ? -7 : 7), color, alpha, "center", o);
          break;
        }
        case "liquidity":
        case "sr":
        case "level": {
          if (pass !== "top") break;
          const yy = y(o.price);
          const strength = o.kind === "sr" ? Math.min(3, 1 + Math.floor((Number(o.meta.swings) || 0) / 2)) : 1;
          const dash = o.kind === "liquidity" ? [2, 3] : o.kind === "level" ? [6, 4] : [];
          this.line(ctx, x1, x2, yy, color, alpha * (o.kind === "sr" ? 0.8 : 1), strength, dashed ? [3, 3] : dash, hi);
          this.drawn.push({ obj: o, kind: "line", box: { x1, x2, y1: yy, y2: yy } });
          const lx = Math.min(x2, width - 4);
          this.text(ctx, labelOf(o), lx - 2, yy - 6, color, alpha, "right", o);
          break;
        }
        case "swing": {
          if (pass !== "top") break;
          const high = o.meta.side === "high";
          const yy = y(o.price) + (high ? -8 : 8);
          const external = o.meta.scope === "external";
          if (o.status === "candidate") this.text(ctx, "?", x1, yy, color, 0.6, "center", o);
          else this.text(ctx, o.type, x1, yy + (external ? (high ? -10 : 10) : 0), external ? this.src.labelColor() : color, alpha, "center", o, external);
          break;
        }
        case "sweep":
        case "session-event":
        case "pattern": {
          if (pass !== "top") break;
          const below = o.direction === "bullish";
          const yy = y(o.price) + (below ? 20 : -20);
          this.text(ctx, labelOf(o), x(o.confirmedIndex), yy, color, alpha, "center", o, o.kind === "sweep");
          break;
        }
      }
    }
  }

  /** Ids of the newest `maxLive` live objects of each capped kind that pass the display filters. */
  private newestLive(store: StoreData, settings: PriceActionSettings): Set<string> {
    const out = new Set<string>();
    for (const kind of CAPPED) {
      const ids = store.byKind[kind] ?? [];
      let n = 0;
      for (let i = ids.length - 1; i >= 0; i--) {
        const o = store.objects[ids[i]];
        if (isFinished(o) || o.developing || !isShown(o, settings)) continue;
        if (settings.maxLive > 0 && n >= settings.maxLive) break;
        out.add(o.id);
        n++;
      }
    }
    return out;
  }

  private rect(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, fill: number, stroke: number, dashed: boolean, hi: boolean) {
    if (![x1, x2, y1, y2].every(Number.isFinite)) return;
    const left = Math.min(x1, x2), top = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.max(1, Math.abs(y2 - y1));
    if (fill > 0) {
      ctx.fillStyle = rgba(color, fill);
      ctx.fillRect(left, top, w, h);
    }
    if (stroke > 0 || hi) {
      ctx.save();
      ctx.strokeStyle = rgba(color, hi ? 1 : stroke);
      ctx.lineWidth = hi ? 2 : 1;
      ctx.setLineDash(dashed ? [4, 3] : []);
      ctx.strokeRect(Math.round(left) + 0.5, Math.round(top) + 0.5, w, h);
      ctx.restore();
    }
  }

  private line(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number, color: string, alpha: number, width: number, dash: number[], hi: boolean) {
    if (![x1, x2, y].every(Number.isFinite)) return;
    ctx.save();
    ctx.strokeStyle = rgba(color, alpha);
    ctx.lineWidth = hi ? width + 1.5 : width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    const yy = Math.round(y) + 0.5;
    ctx.moveTo(x1, yy);
    ctx.lineTo(x2, yy);
    ctx.stroke();
    ctx.restore();
  }

  private text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, alpha: number, align: CanvasTextAlign, obj: PAObject, bold = false) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    ctx.save();
    ctx.font = bold ? `600 ${FONT}` : FONT;
    ctx.textAlign = align;
    ctx.fillStyle = rgba(color, alpha);
    ctx.fillText(s, x, y);
    const w = ctx.measureText(s).width;
    ctx.restore();
    const x1 = align === "left" ? x : align === "right" ? x - w : x - w / 2;
    this.drawn.push({ obj, kind: "text", box: { x1, x2: x1 + w, y1: y - 6, y2: y + 6 } });
  }
}
