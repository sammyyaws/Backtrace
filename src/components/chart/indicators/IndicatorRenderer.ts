import {
  AreaSeries,
  BaselineSeries,
  LineSeries,
  LineStyle,
  LineType,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
  type Time,
  type WhitespaceData,
} from "lightweight-charts";
import { rgba } from "@/lib/drawing/colors";
import {
  formatIndicatorValue,
  type CalcStats,
  type CalculationResult,
  type IndicatorDefinition,
  type IndicatorInstance,
  type OutputDef,
  type OutputStyle,
  type PlotType,
} from "@/lib/indicators";
import { HistogramSeries, type HistogramPoint } from "./HistogramSeries";
import { IndicatorOverlay } from "./IndicatorOverlay";

/**
 * Indicator Engine — rendering of ONE indicator instance (Indicator SRS §12, §25 layer 3).
 *
 * Turns a CalculationResult into Lightweight Charts series:
 *   - one series per output (two for "segmented" outputs such as VWAP and pivots, alternating by
 *     segment, so a new period never gets a line joining it to the previous one),
 *   - an IndicatorOverlay pane primitive for fills and horizontal levels.
 *
 * It never calculates indicator values. It only maps bar indices to times, applies styles, and
 * converts NaN into chart "whitespace" so gaps stay gaps (SRS §12.2).
 *
 * Lifecycle: the adapter creates a renderer when the layout changes (pane, plot types), then calls
 * setData()/applyStyles()/setShown() for ordinary updates, and dispose() when the indicator goes.
 * Series are NOT recreated for data, style or visibility changes (SRS §12.2, §17).
 */

/** Where and how this instance is drawn. Provided by the adapter. */
export interface RenderTarget {
  chart: IChartApi;
  paneIndex: number;
  /** "right" (the pane's main scale) or a private overlay scale id. */
  priceScaleId: string;
  /** Instrument decimals for price-unit outputs. */
  pricePrecision: number;
}

/** Bar times for mapping indices to chart time, plus the bar interval for future bars. */
export interface TimeBase {
  times: Float64Array;
  length: number;
  interval: number;
}

interface OutputSlot {
  def: OutputDef;
  /** Index into def.outputs / result.values. */
  k: number;
  /** One series, or two (even/odd segments) for segmented outputs. */
  series: ISeriesApi<SeriesType, Time>[];
}

const LINE_STYLE = { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted } as const;

export class IndicatorRenderer {
  readonly id: string;
  private inst: IndicatorInstance;
  private readonly def: IndicatorDefinition;
  private readonly target: RenderTarget;
  private slots: OutputSlot[] = [];
  private overlay: IndicatorOverlay;
  private result: CalculationResult | null = null;
  private time: TimeBase = { times: new Float64Array(), length: 0, interval: 60 };
  /** Bars already sent to the chart (enables cheap series.update() for live candles). */
  private renderedLength = 0;
  private shown = true;
  private disposed = false;

  constructor(inst: IndicatorInstance, def: IndicatorDefinition, target: RenderTarget) {
    this.id = inst.id;
    this.inst = inst;
    this.def = def;
    this.target = target;
    this.overlay = new IndicatorOverlay({
      referenceSeries: () => this.referenceSeries(),
      valueAt: (key, logical) => this.valueAtLogical(key, logical),
      fills: () => (this.def.fills ?? []).map((d) => ({ def: d, style: this.inst.styles.fills[d.key] })).filter((f) => f.style),
      levels: () => (this.def.levels ?? []).map((d) => ({ def: d, style: this.inst.styles.levels[d.key] })).filter((l) => l.style),
      params: () => this.inst.params,
      shown: () => this.shown && this.inst.visible,
    });
    this.build();
  }

  /** A key that changes when series must be recreated (pane or plot type changes). */
  static layoutKey(inst: IndicatorInstance, paneIndex: number, scaleId: string): string {
    const plots = Object.entries(inst.styles.outputs ?? {}).map(([k, s]) => `${k}:${s.plot}`).join(",");
    return `${inst.id}@${paneIndex}/${scaleId}[${plots}]`;
  }

  /* ---------------------------------------------------------------------------------------------
   * Building series
   * ------------------------------------------------------------------------------------------- */

  private build() {
    const { chart, paneIndex } = this.target;
    this.def.outputs.forEach((o, k) => {
      const style = this.inst.styles.outputs[o.key];
      const count = o.segmented ? 2 : 1;
      const series: ISeriesApi<SeriesType, Time>[] = [];
      for (let i = 0; i < count; i++) series.push(this.createSeries(style.plot, chart, paneIndex));
      this.slots.push({ def: o, k, series });
    });
    chart.panes()[paneIndex]?.attachPrimitive(this.overlay);
    this.applyStyles(this.inst);
  }

  private createSeries(plot: PlotType, chart: IChartApi, pane: number): ISeriesApi<SeriesType, Time> {
    const base = { priceScaleId: this.target.priceScaleId, lastValueVisible: false, priceLineVisible: false };
    switch (plot) {
      case "area":
        return chart.addSeries(AreaSeries, base, pane) as ISeriesApi<SeriesType, Time>;
      case "baseline":
        return chart.addSeries(BaselineSeries, { ...base, baseValue: { type: "price", price: 0 } }, pane) as ISeriesApi<SeriesType, Time>;
      case "histogram":
        return chart.addCustomSeries(new HistogramSeries(), base, pane) as unknown as ISeriesApi<SeriesType, Time>;
      default:
        return chart.addSeries(LineSeries, base, pane) as ISeriesApi<SeriesType, Time>;
    }
  }

  /* ---------------------------------------------------------------------------------------------
   * Styles and visibility
   * ------------------------------------------------------------------------------------------- */

  /** Apply the instance's styles to every series (no recreation). */
  applyStyles(inst: IndicatorInstance) {
    const stylesChanged = inst.styles !== this.inst.styles;
    this.inst = inst;
    for (const slot of this.slots) {
      const style = inst.styles.outputs[slot.def.key];
      if (!style) continue;
      const visible = this.shown && inst.visible && style.visible;
      for (const s of slot.series) s.applyOptions({ ...this.optionsFor(style, slot.def), visible });
    }
    // Palette colours are baked into data points, so a style change re-sends the data.
    if (stylesChanged && this.result) this.pushAll();
    this.overlay.update();
  }

  /** Hide everything (indicator hidden, pane collapsed) without destroying the series. */
  setShown(shown: boolean) {
    if (shown === this.shown) return;
    this.shown = shown;
    this.applyStyles(this.inst);
  }

  private optionsFor(style: OutputStyle, o: OutputDef) {
    const color = rgba(style.color, style.opacity);
    const format = {
      type: "custom" as const,
      minMove: 1e-10,
      formatter: (v: number) => formatIndicatorValue(v, o.format, this.inst.styles.precision, this.target.pricePrecision),
    };
    const common = {
      priceFormat: format,
      lastValueVisible: style.visible,
      title: "",
      // Pivot levels far from price shouldn't squash the candles (SRS §7.3 automatic scaling).
      autoscaleInfoProvider: o.noAutoscale ? () => null : undefined,
    };
    const lineStyle = LINE_STYLE[style.lineStyle];
    switch (style.plot) {
      case "area":
        return { ...common, lineColor: color, lineWidth: style.lineWidth as 1, lineStyle, topColor: rgba(style.color, style.fillOpacity), bottomColor: rgba(style.color, 0) };
      case "baseline":
        return {
          ...common,
          topLineColor: color,
          topFillColor1: rgba(style.color, style.fillOpacity),
          topFillColor2: rgba(style.color, 0.02),
          bottomLineColor: rgba(style.colorBelow, style.opacity),
          bottomFillColor1: rgba(style.colorBelow, 0.02),
          bottomFillColor2: rgba(style.colorBelow, style.fillOpacity),
          lineWidth: style.lineWidth as 1,
          lineStyle,
        };
      case "histogram":
        return { ...common, color, widthPercent: style.columnWidth };
      default:
        return {
          ...common,
          color,
          lineWidth: style.lineWidth as 1,
          lineStyle,
          lineType: style.plot === "step" ? LineType.WithSteps : LineType.Simple,
          lineVisible: style.plot !== "circles",
          pointMarkersVisible: style.plot === "circles",
          pointMarkersRadius: style.plot === "circles" ? Math.max(1.5, style.lineWidth) : undefined,
          crosshairMarkerVisible: style.plot !== "circles",
        };
    }
  }

  /* ---------------------------------------------------------------------------------------------
   * Data
   * ------------------------------------------------------------------------------------------- */

  /**
   * New calculation results. Live updates of the last bar(s) use series.update() (cheap); anything
   * else re-sends the series with setData().
   */
  setData(result: CalculationResult, time: TimeBase, stats: CalcStats | null) {
    if (this.disposed) return;
    const timeChanged = time.times !== this.time.times && (time.length < this.renderedLength || time.interval !== this.time.interval);
    this.result = result;
    this.time = time;
    const incremental =
      !timeChanged && stats !== null && (stats.mode === "update-last" || stats.mode === "append") &&
      stats.from >= this.renderedLength - 1 && result.length - stats.from <= 5 && this.renderedLength > 0;
    if (incremental && this.slots.every((s) => !s.def.segmented && !s.def.offset)) {
      for (let i = stats!.from; i < result.length; i++) for (const slot of this.slots) slot.series[0].update(this.point(slot, i, i) as never);
      this.renderedLength = result.length;
    } else {
      this.pushAll();
    }
    this.overlay.update();
  }

  /** Send every output in full. */
  private pushAll() {
    const r = this.result;
    if (!r) return;
    for (const slot of this.slots) {
      const shift = slot.def.offset?.(this.inst.params) ?? 0;
      const lists: (HistogramPoint | WhitespaceData<Time> | { time: Time; value: number; color?: string })[][] = slot.series.map(() => []);
      let segment = 0;
      const breaks = r.breaks[slot.k];
      for (let i = 0; i < r.length; i++) {
        const j = i + shift;
        if (j < 0) continue; // shifted off the left edge (e.g. lagging span's first bars)
        if (slot.def.segmented && breaks[i] && i > 0) segment++;
        const time = this.timeAt(j);
        const target = slot.def.segmented ? segment % 2 : 0;
        lists.forEach((list, s) => list.push(s === target ? this.point(slot, i, j) : { time }));
      }
      slot.series.forEach((s, idx) => s.setData(lists[idx] as never));
    }
    this.renderedLength = r.length;
  }

  /** Chart point for output `slot` from bar i drawn at index j. NaN becomes whitespace (a gap). */
  private point(slot: OutputSlot, i: number, j: number) {
    const time = this.timeAt(j);
    const v = this.result!.values[slot.k][i];
    if (!Number.isFinite(v)) return { time };
    const style = this.inst.styles.outputs[slot.def.key];
    const idx = this.result!.colors[slot.k][i];
    const hex = idx === 0 ? style.color : style.palette[idx - 1] ?? style.color;
    const color = rgba(hex, style.opacity);
    // Lines only carry a per-point colour when the output has a palette (e.g. SAR dots up/down).
    if (style.plot === "histogram") return { time, value: v, color };
    if (slot.def.palette?.length && (style.plot === "line" || style.plot === "step" || style.plot === "circles")) return { time, value: v, color };
    return { time, value: v };
  }

  /** Chart time for bar index j; indices past the last bar are extrapolated by the interval. */
  private timeAt(j: number): Time {
    const { times, length, interval } = this.time;
    if (j < length) return times[j] as Time;
    return (times[length - 1] + (j - length + 1) * interval) as Time;
  }

  /* ---------------------------------------------------------------------------------------------
   * Reading values (legend, overlay)
   * ------------------------------------------------------------------------------------------- */

  /** Value an output shows at a chart logical index (bar index + offset). */
  valueAtLogical(outputKey: string, logical: number): number {
    const slot = this.slots.find((s) => s.def.key === outputKey);
    const r = this.result;
    if (!slot || !r) return NaN;
    const i = Math.round(logical) - (slot.def.offset?.(this.inst.params) ?? 0);
    return i >= 0 && i < r.length ? r.values[slot.k][i] : NaN;
  }

  /** Legend entries at a logical index: visible outputs with their colour and formatted value. */
  legendValues(logical: number): { key: string; label: string; color: string; text: string }[] {
    const out: { key: string; label: string; color: string; text: string }[] = [];
    for (const slot of this.slots) {
      const style = this.inst.styles.outputs[slot.def.key];
      if (!style?.visible || !this.hasValues(slot)) continue;
      const v = this.valueAtLogical(slot.def.key, logical);
      const i = Math.round(logical) - (slot.def.offset?.(this.inst.params) ?? 0);
      const idx = this.result && i >= 0 && i < this.result.length ? this.result.colors[slot.k][i] : 0;
      const color = idx === 0 ? style.color : style.palette[idx - 1] ?? style.color;
      out.push({ key: slot.def.key, label: slot.def.label, color, text: formatIndicatorValue(v, slot.def.format, this.inst.styles.precision, this.target.pricePrecision) });
    }
    return out;
  }

  /** Does this output have any value at all? (Cached per result; optional outputs often have none.) */
  private hasValuesCache = new WeakMap<Float64Array, boolean>();
  private hasValues(slot: OutputSlot): boolean {
    const r = this.result;
    if (!r) return false;
    const arr = r.values[slot.k];
    let known = this.hasValuesCache.get(arr);
    if (known === undefined || !known) {
      known = false;
      for (let i = 0; i < r.length; i++) if (arr[i] === arr[i]) { known = true; break; }
      this.hasValuesCache.set(arr, known);
    }
    return known;
  }

  /** First visible series (coordinate conversion for the overlay). */
  referenceSeries(): ISeriesApi<SeriesType, Time> | null {
    for (const slot of this.slots) if (this.inst.styles.outputs[slot.def.key]?.visible) return slot.series[0];
    return this.slots[0]?.series[0] ?? null;
  }

  /** Series count (debug inspector). */
  get seriesCount(): number {
    return this.slots.reduce((n, s) => n + s.series.length, 0);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const { chart, paneIndex } = this.target;
    try {
      chart.panes()[paneIndex]?.detachPrimitive(this.overlay);
    } catch {
      // The pane may already be gone.
    }
    for (const slot of this.slots) for (const s of slot.series) chart.removeSeries(s);
    this.slots = [];
  }
}
