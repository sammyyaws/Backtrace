import type {
  CustomData,
  CustomSeriesOptions,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  PaneRendererCustomData,
  PriceToCoordinateConverter,
  Time,
  WhitespaceData,
} from "lightweight-charts";
import { customSeriesDefaultOptions } from "lightweight-charts";
import type { CanvasRenderingTarget2D } from "fancy-canvas";

/**
 * Indicator Engine — histogram plot with adjustable column width (Indicator Engine SRS §6.2).
 *
 * Lightweight Charts' built-in histogram has no width setting, so indicator histograms (MACD,
 * Volume, Awesome Oscillator...) use this small custom series instead (SRS §12.2 "custom renderers
 * when native chart series are insufficient"). Columns grow from 0 (or from the bottom of the pane
 * for all-positive data like volume, as the zero line is then usually off screen anyway).
 */

export interface HistogramPoint extends CustomData<Time> {
  value: number;
  /** Column colour (palette colour chosen by the calculation). */
  color: string;
}

export interface HistogramOptions extends CustomSeriesOptions {
  /** Column width as a percentage of the space between bars, 10..100. */
  widthPercent: number;
}

const defaults: HistogramOptions = { ...customSeriesDefaultOptions, widthPercent: 80, color: "#26a69a" };

class HistogramRenderer implements ICustomSeriesPaneRenderer {
  private data: PaneRendererCustomData<Time, HistogramPoint> | null = null;
  private options: HistogramOptions = defaults;

  update(data: PaneRendererCustomData<Time, HistogramPoint>, options: HistogramOptions) {
    this.data = data;
    this.options = options;
  }

  draw(target: CanvasRenderingTarget2D, toY: PriceToCoordinateConverter) {
    const data = this.data;
    const range = data?.visibleRange;
    if (!data || !range) return;
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
      const zero = toY(0);
      const base = zero === null ? ctx.canvas.height / vr : zero;
      // At least 1 device pixel wide so dense charts still show every column.
      const width = Math.max(1, Math.floor(data.barSpacing * hr * (this.options.widthPercent / 100)));
      for (let i = range.from; i < range.to; i++) {
        const bar = data.bars[i];
        const v = bar.originalData.value;
        if (!Number.isFinite(v)) continue;
        const y = toY(v);
        if (y === null) continue;
        const x = Math.round(bar.x * hr - width / 2);
        const top = Math.round(Math.min(y, base) * vr);
        const bottom = Math.round(Math.max(y, base) * vr);
        // barColor = the point's colour, or the series colour when the point has none.
        ctx.fillStyle = bar.barColor || bar.originalData.color || this.options.color;
        ctx.fillRect(x, top, width, Math.max(1, bottom - top));
      }
    });
  }
}

export class HistogramSeries implements ICustomSeriesPaneView<Time, HistogramPoint, HistogramOptions> {
  private readonly r = new HistogramRenderer();

  renderer() {
    return this.r;
  }

  update(data: PaneRendererCustomData<Time, HistogramPoint>, options: HistogramOptions) {
    this.r.update(data, options);
  }

  /** Values the price scale should fit: the column top and its base (0). */
  priceValueBuilder(p: HistogramPoint) {
    return [0, p.value, p.value];
  }

  isWhitespace(p: HistogramPoint | WhitespaceData<Time>): p is WhitespaceData<Time> {
    return !Number.isFinite((p as Partial<HistogramPoint>).value);
  }

  defaultOptions() {
    return defaults;
  }
}
