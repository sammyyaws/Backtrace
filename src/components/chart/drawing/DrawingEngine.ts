import type {
  IChartApi, ISeriesApi, ISeriesPrimitive, IPrimitivePaneView, IPrimitivePaneRenderer, Logical, SeriesAttachedParameter, SeriesType, Time,
} from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";
import { SeriesData } from "@/lib/drawing/mapper";
import { makeFormatter } from "@/lib/drawing/format";
import { getTool } from "@/lib/drawing/registry";
import { renderHandle, renderShapes } from "@/lib/drawing/render";
import { shapesAreFinite, shapesBounds } from "@/lib/drawing/shapes";
import { snapToCandle } from "@/lib/drawing/magnet";
import type { Anchor, BuildContext, Drawing, DrawingStyle, Formatter, Mapper, Point, Rect, Shape } from "@/lib/drawing/types";
import type { AppStore } from "@/store/store";
import type { Candle } from "@/lib/market/types";

/**
 * The chart-library ADAPTER of the drawing engine (Drawing Tools Spec §7.1-7.3).
 *
 * It is the only place that knows Lightweight Charts. It supplies the engine with
 *   - a Mapper (time/price <-> pixels), including times beyond the loaded candles,
 *   - a canvas to paint on (a series "primitive" drawn above the candles),
 * and keeps the shapes of the last frame so the pointer controller can hit-test them.
 *
 * Everything else (what a drawing looks like, how it is edited) lives in lib/drawing and the Redux store.
 */

export interface Preview {
  toolId: string;
  anchors: Anchor[];
  style: DrawingStyle;
  props: Record<string, unknown>;
}

export interface Palette {
  /** Chart background (handle fill). */
  background: string;
  /** Accent colour for selection handles. */
  accent: string;
}

export class DrawingEngine {
  readonly store: AppStore;
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private requestUpdate: (() => void) | null = null;
  private data = new SeriesData();
  private fmt: Formatter = makeFormatter(2);
  private palette: Palette = { background: "#131722", accent: "#2962ff" };
  /** Shapes built during the last paint, by drawing id (used for hit testing). */
  private shapes = new Map<string, Shape[]>();
  private lastView: Rect = { x0: 0, y0: 0, x1: 0, y1: 0 };

  preview: Preview | null = null;
  marquee: Rect | null = null;
  hoverId: string | null = null;
  /** Index of the anchor handle being dragged (drawn larger). */
  activeHandle: { id: string; index: number } | null = null;

  private readonly primitive: ISeriesPrimitive<Time>;
  private unsubscribe: (() => void) | null = null;
  private last = { byId: null as unknown, order: null as unknown, sel: null as unknown, hide: false, instrument: "" };

  constructor(store: AppStore) {
    this.store = store;
    this.primitive = new EnginePrimitive(this);
    // Repaint whenever something the drawings depend on changes.
    this.unsubscribe = store.subscribe(() => {
      const s = store.getState();
      const l = this.last;
      if (l.byId !== s.drawings.byId || l.order !== s.drawings.order || l.sel !== s.drawings.selectedIds || l.hide !== s.drawings.hideAll || l.instrument !== s.chart.instrumentId) {
        this.last = { byId: s.drawings.byId, order: s.drawings.order, sel: s.drawings.selectedIds, hide: s.drawings.hideAll, instrument: s.chart.instrumentId };
        this.update();
      }
    });
  }

  /* ---------------------------------------------------------------- wiring */

  /** Attach to a chart's main series. Call again whenever the series is re-created (chart type, theme...). */
  attach(chart: IChartApi, series: ISeriesApi<SeriesType>) {
    this.detach();
    this.chart = chart;
    this.series = series;
    series.attachPrimitive(this.primitive);
  }

  detach() {
    if (this.series) {
      try {
        this.series.detachPrimitive(this.primitive);
      } catch {
        /* the series may already be removed together with the chart */
      }
    }
    this.series = null;
    this.requestUpdate = null;
  }

  dispose() {
    this.detach();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.chart = null;
  }

  /** Called by the primitive when the chart gives it the repaint callback. */
  setRequestUpdate(fn: (() => void) | null) {
    this.requestUpdate = fn;
  }

  update() {
    this.requestUpdate?.();
  }

  setCandles(candles: readonly Candle[]) {
    this.data = new SeriesData(candles);
    this.update();
  }

  setPrecision(precision: number) {
    this.fmt = makeFormatter(precision);
    this.update();
  }

  setPalette(p: Palette) {
    this.palette = p;
    this.update();
  }

  /* ---------------------------------------------------------------- coordinates */

  get candles(): SeriesData {
    return this.data;
  }

  /** The plot area in pixels (excluding the price and time scales). */
  view(): Rect {
    const size = this.chart?.paneSize();
    return size ? { x0: 0, y0: 0, x1: size.width, y1: size.height } : this.lastView;
  }

  readonly mapper: Mapper = {
    x: (time) => {
      const v = this.chart?.timeScale().logicalToCoordinate(this.data.axis.toLogical(time) as Logical);
      return v ?? Number.NaN;
    },
    y: (price) => this.series?.priceToCoordinate(price) ?? Number.NaN,
    time: (x) => {
      const l = this.chart?.timeScale().coordinateToLogical(x);
      return l === null || l === undefined ? Number.NaN : this.data.axis.toTime(l);
    },
    price: (y) => this.series?.coordinateToPrice(y) ?? Number.NaN,
    bars: (t0, t1) => this.data.axis.toLogical(t1) - this.data.axis.toLogical(t0),
  };

  /** A pixel position as an anchor. With `magnet`, snaps to the nearest candle value. Null if the chart can't convert it yet. */
  anchorAt(p: Point, magnet: boolean): Anchor | null {
    const logical = this.chart?.timeScale().coordinateToLogical(p.x);
    const price = this.series?.coordinateToPrice(p.y);
    if (logical === null || logical === undefined || price === null || price === undefined) return null;
    if (magnet) return snapToCandle(this.data, this.data.axis, logical, price, (v) => this.mapper.y(v));
    return { time: this.data.axis.toTime(logical), price };
  }

  pointOf(a: Anchor): Point {
    return { x: this.mapper.x(a.time), y: this.mapper.y(a.price) };
  }

  /* ---------------------------------------------------------------- building shapes */

  /** Turn a drawing (or a preview) into shapes. Never throws; returns [] for anything it can't draw. */
  buildShapes(toolId: string, anchors: Anchor[], style: DrawingStyle, props: Record<string, unknown>, draft: boolean): Shape[] {
    const tool = getTool(toolId);
    if (!tool || anchors.length === 0) return [];
    const pts = anchors.map((a) => this.pointOf(a));
    if (!pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) return [];
    const ctx: BuildContext = { anchors, pts, style, props, view: this.view(), map: this.mapper, data: this.data, fmt: this.fmt, draft };
    try {
      const shapes = tool.build(ctx);
      return shapesAreFinite(shapes) ? shapes : [];
    } catch {
      return [];
    }
  }

  /** Drawings that should be on screen now: this instrument, visible, in z-order. */
  visibleDrawings(): Drawing[] {
    const s = this.store.getState();
    if (s.drawings.hideAll) return [];
    const out: Drawing[] = [];
    for (const id of s.drawings.order) {
      const d = s.drawings.byId[id];
      if (d && d.visible && d.instrumentId === s.chart.instrumentId) out.push(d);
    }
    return out;
  }

  /** Shapes from the last paint. */
  shapesOf(id: string): Shape[] {
    return this.shapes.get(id) ?? [];
  }

  /** Screen points of a drawing's anchors (handle positions). */
  handlesOf(d: Drawing): Point[] {
    return d.anchors.map((a) => this.pointOf(a)).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  }

  /* ---------------------------------------------------------------- painting */

  /** Paint everything. `size` is the plot area in CSS pixels. */
  paint(ctx: CanvasRenderingContext2D, size: { width: number; height: number }) {
    const view: Rect = { x0: 0, y0: 0, x1: size.width, y1: size.height };
    this.lastView = view;
    const state = this.store.getState();
    const selected = new Set(state.drawings.selectedIds);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, size.width, size.height);
    ctx.clip();

    this.shapes.clear();
    for (const d of this.visibleDrawings()) {
      const shapes = this.buildShapes(d.tool, d.anchors, d.style, d.props, false);
      this.shapes.set(d.id, shapes);
      renderShapes(ctx, shapes);
      if (selected.has(d.id) && shapes.length) this.paintSelection(ctx, d, state.drawings.selectedIds.length === 1);
      else if (d.id === this.hoverId && shapes.length) this.paintHover(ctx, shapes);
    }

    if (this.preview) {
      const p = this.preview;
      ctx.globalAlpha = 0.95;
      renderShapes(ctx, this.buildShapes(p.toolId, p.anchors, p.style, p.props, true));
      ctx.globalAlpha = 1;
    }

    if (this.marquee) {
      const m = this.marquee;
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = this.palette.accent;
      ctx.fillStyle = `${this.palette.accent}22`;
      ctx.lineWidth = 1;
      ctx.fillRect(Math.min(m.x0, m.x1), Math.min(m.y0, m.y1), Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
      ctx.strokeRect(Math.min(m.x0, m.x1), Math.min(m.y0, m.y1), Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
    }
    ctx.restore();
  }

  private paintHover(ctx: CanvasRenderingContext2D, shapes: Shape[]) {
    const b = shapesBounds(shapes);
    if (!b) return;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = `${this.palette.accent}99`;
    ctx.strokeRect(b.x0 - 4, b.y0 - 4, b.x1 - b.x0 + 8, b.y1 - b.y0 + 8);
    ctx.setLineDash([]);
  }

  /** Handles at every anchor of a single selected drawing; a dashed outline for multi-selection. */
  private paintSelection(ctx: CanvasRenderingContext2D, d: Drawing, single: boolean) {
    if (single && !d.locked) {
      d.anchors.forEach((a, i) => {
        const p = this.pointOf(a);
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
        const active = this.activeHandle?.id === d.id && this.activeHandle.index === i;
        renderHandle(ctx, p, 5, this.palette.accent, this.palette.background, active);
      });
    } else {
      this.paintHover(ctx, this.shapesOf(d.id));
    }
  }
}

/* -------------------------------------------------------------------- primitive */

class EnginePrimitive implements ISeriesPrimitive<Time> {
  private readonly view: IPrimitivePaneView;

  constructor(private readonly engine: DrawingEngine) {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: CanvasRenderingTarget2D) => {
        target.useMediaCoordinateSpace(({ context, mediaSize }) => engine.paint(context, mediaSize));
      },
    };
    // 'top' draws above the candles and the crosshair-free layers.
    this.view = { zOrder: () => "top", renderer: () => renderer };
  }

  attached(param: SeriesAttachedParameter<Time>) {
    this.engine.setRequestUpdate(param.requestUpdate);
  }

  detached() {
    this.engine.setRequestUpdate(null);
  }

  paneViews() {
    return [this.view];
  }
}
