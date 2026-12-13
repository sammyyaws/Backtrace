import type { IChartApi, IPanePrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, PaneAttachedParameter, SeriesType, Time } from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";
import { rgba } from "@/lib/drawing/colors";
import type { FillDef, LevelDef, Params } from "@/lib/indicators";
import type { FillStyle, LevelStyle } from "@/lib/indicators";

/**
 * Indicator Engine — fills and horizontal levels for one indicator instance (Indicator SRS §6.3, §6.4).
 *
 * Lightweight Charts can't fill the area between two lines, so this pane primitive draws:
 *   - fills between two outputs (Bollinger background, Ichimoku cloud with up/down colours) or two
 *     levels (RSI 30–70 band), and
 *   - horizontal reference levels (RSI 70/50/30, zero lines), dashed by default.
 *
 * It draws BELOW the series. It only reads values the calculator produced (SRS §25: the rendering
 * layer never calculates indicator values); positions come from the chart's own coordinate API.
 */

/** What the overlay needs from its owner, read fresh at every paint. */
export interface OverlaySource {
  /** A visible series of this indicator, used to convert prices to y (all share one price scale). */
  referenceSeries(): ISeriesApi<SeriesType, Time> | null;
  /** Value an output shows at a chart logical index (offset already applied), or NaN. */
  valueAt(outputKey: string, logical: number): number;
  fills(): { def: FillDef; style: FillStyle }[];
  levels(): { def: LevelDef; style: LevelStyle }[];
  params(): Params;
  /** False when the indicator, its pane or the whole overlay is hidden. */
  shown(): boolean;
}

const DASH: Record<string, number[]> = { solid: [], dashed: [6, 4], dotted: [2, 3] };

export class IndicatorOverlay implements IPanePrimitive<Time> {
  private chart: IChartApi | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly view: IPrimitivePaneView;

  constructor(private readonly src: OverlaySource) {
    const renderer: IPrimitivePaneRenderer = {
      draw: () => {},
      // drawBackground runs before series are drawn, so fills sit underneath the lines.
      drawBackground: (target: CanvasRenderingTarget2D) => {
        target.useMediaCoordinateSpace(({ context, mediaSize }) => this.paint(context, mediaSize.width));
      },
    };
    this.view = { zOrder: () => "bottom", renderer: () => renderer };
  }

  attached(p: PaneAttachedParameter<Time>) {
    this.chart = p.chart;
    this.requestUpdate = p.requestUpdate;
  }

  detached() {
    this.chart = null;
    this.requestUpdate = null;
  }

  paneViews() {
    return [this.view];
  }

  /** Ask the chart to repaint (after data or style changes). */
  update() {
    this.requestUpdate?.();
  }

  private paint(ctx: CanvasRenderingContext2D, width: number) {
    const series = this.src.referenceSeries();
    if (!this.chart || !series || !this.src.shown()) return;
    const params = this.src.params();
    const levelValue = new Map(this.src.levels().map(({ def }) => [def.key, def.value(params)]));
    const ts = this.chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    const toY = (v: number) => (Number.isFinite(v) ? series.priceToCoordinate(v) : null);

    // Fills first (underneath the level lines).
    for (const { def, style } of this.src.fills()) {
      if (!style.visible || !range) continue;
      const side = (s: FillDef["upper"], logical: number) => (typeof s === "string" ? this.src.valueAt(s, logical) : levelValue.get(s.level) ?? NaN);
      if (typeof def.upper !== "string" && typeof def.lower !== "string") {
        // Band between two constant levels: one rectangle across the pane.
        const y1 = toY(side(def.upper, 0)), y2 = toY(side(def.lower, 0));
        if (y1 === null || y2 === null) continue;
        ctx.fillStyle = rgba(style.color, style.opacity);
        ctx.fillRect(0, Math.min(y1, y2), width, Math.abs(y2 - y1));
        continue;
      }
      this.paintBand(ctx, Math.floor(range.from) - 1, Math.ceil(range.to) + 1, (l) => side(def.upper, l), (l) => side(def.lower, l), style, toY);
    }

    // Levels.
    for (const { def, style } of this.src.levels()) {
      if (!style.visible) continue;
      const y = toY(levelValue.get(def.key) ?? NaN);
      if (y === null) continue;
      ctx.save();
      ctx.strokeStyle = rgba(style.color, style.opacity);
      ctx.lineWidth = style.lineWidth;
      ctx.setLineDash(DASH[style.lineStyle] ?? []);
      ctx.beginPath();
      const yy = Math.round(y) + (style.lineWidth % 2 ? 0.5 : 0); // crisp 1px lines
      ctx.moveTo(0, yy);
      ctx.lineTo(width, yy);
      ctx.stroke();
      ctx.restore();
    }
  }

  /**
   * Fill between two value series over logical indices [from, to]. Runs break at missing values;
   * when `colorBelow` differs, the fill switches colour exactly where the lines cross.
   */
  private paintBand(
    ctx: CanvasRenderingContext2D,
    from: number,
    to: number,
    upper: (l: number) => number,
    lower: (l: number) => number,
    style: FillStyle,
    toY: (v: number) => number | null,
  ) {
    const ts = this.chart!.timeScale();
    type P = { x: number; u: number; d: number; above: boolean };
    let run: P[] = [];
    const flush = () => {
      if (run.length >= 2) {
        ctx.fillStyle = rgba(run[0].above ? style.color : style.colorBelow, style.opacity);
        ctx.beginPath();
        run.forEach((p, i) => (i ? ctx.lineTo(p.x, p.u) : ctx.moveTo(p.x, p.u)));
        for (let i = run.length - 1; i >= 0; i--) ctx.lineTo(run[i].x, run[i].d);
        ctx.closePath();
        ctx.fill();
      }
      run = [];
    };
    let prev: (P & { uv: number; dv: number }) | null = null;
    for (let l = from; l <= to; l++) {
      const uv = upper(l), dv = lower(l);
      const x = ts.logicalToCoordinate(l as never);
      const yu = toY(uv), yd = toY(dv);
      if (x === null || yu === null || yd === null) {
        flush();
        prev = null;
        continue;
      }
      const above = uv >= dv;
      const p = { x, u: yu, d: yd, above, uv, dv };
      if (prev && prev.above !== above) {
        // Lines cross between prev and p: end this run at the crossing and start the next from it.
        const t = (prev.uv - prev.dv) / (prev.uv - prev.dv - (uv - dv));
        const cx = prev.x + (x - prev.x) * t;
        const cy = prev.u + (yu - prev.u) * t;
        run.push({ x: cx, u: cy, d: cy, above: prev.above });
        flush();
        run.push({ x: cx, u: cy, d: cy, above });
      }
      run.push(p);
      prev = p;
    }
    flush();
  }
}
