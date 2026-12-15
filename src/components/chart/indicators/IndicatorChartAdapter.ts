import type { IChartApi, ISeriesApi, MouseEventParams, SeriesType, Time } from "lightweight-charts";
import {
  IndicatorCalculator,
  MAIN_PANE,
  alignCloses,
  createLogger,
  getIndicator,
  toMarketSeries,
  typicalInterval,
  EMPTY_SERIES,
  type CandleLike,
  type CalcStats,
  type IndicatorDefinition,
  type IndicatorInstance,
  type MarketSeries,
} from "@/lib/indicators";
import { marketApi } from "@/store/api/marketApi";
import type { Timeframe } from "@/lib/market/timeframes";
import { setPaneSizes, type IndicatorsState } from "@/store/slices/indicatorsSlice";
import type { AppStore } from "@/store/store";
import { IndicatorRenderer, type TimeBase } from "./IndicatorRenderer";
import { indicatorView, type InstanceStatus, type PaneLayout } from "./viewStore";
import { installInspector } from "./inspector";

/**
 * Indicator Engine — chart integration (Indicator SRS §12, §13, §17; the glue between the layers).
 *
 *   Redux indicators state ──┐
 *   candles (instrument/tf) ─┼─> reconcile() ─> IndicatorCalculator per instance (layer 1)
 *   compare-symbol candles ──┘                 └> IndicatorRenderer per instance (layer 3)
 *
 * reconcile() runs whenever any input changes (batched to once per tick). It:
 *   1. keeps one calculator per instance and dataset; a calculator is reused while params and the
 *      dataset stay the same, so new candles are incremental and switching back to a timeframe
 *      can reuse a cached result (SRS §9.2-7/8, §13);
 *   2. rebuilds series only when the layout changes (panes, plot types); otherwise it updates
 *      data, styles and visibility in place (SRS §12.2);
 *   3. applies pane sizes, collapse and visibility; measures pane positions for the legends;
 *   4. publishes a status per instance (ok / warming up / error...) for the UI.
 *
 * Every calculation is isolated: an error in one indicator is recorded in its status and the
 * others carry on (SRS §18). Open `window.__saysticks.indicators` in the console to inspect it.
 */

const log = createLogger("indicators:render");
const dataLog = createLogger("indicators:data");

/** Height of a collapsed pane: enough for its legend row. */
const COLLAPSED_PX = 28;
/** Calculators kept for recently used datasets (timeframe switches), across all instances. */
const CACHE_SIZE = 60;

interface Runtime {
  inst: IndicatorInstance;
  def: IndicatorDefinition;
  calc: IndicatorCalculator;
  /** dataKey + params: when it changes the calculator is swapped. */
  calcKey: string;
  /** The MarketSeries object last given to the calculator (identity check). */
  fed: MarketSeries | null;
  renderer: IndicatorRenderer | null;
  /** The instance whose styles the renderer currently shows (compared by reference). */
  drawnInst: IndicatorInstance | null;
  layoutKey: string;
  stats: CalcStats | null;
}

export interface MarketInput {
  candles: readonly CandleLike[];
  instrumentId: string;
  timeframe: Timeframe;
  pricePrecision: number;
}

export class IndicatorChartAdapter {
  readonly view = indicatorView;
  private runtimes = new Map<string, Runtime>();
  private cache = new Map<string, IndicatorCalculator>();
  private state: IndicatorsState | null = null;
  private mainSeries: ISeriesApi<SeriesType, Time> | null = null;
  private mainGeneration = 0;
  private builtGeneration = -1;

  private market: MarketInput | null = null;
  private dataKey = "";
  private base: MarketSeries = EMPTY_SERIES;
  private time: TimeBase = { times: new Float64Array(), length: 0, interval: 60 };
  /** Base series plus aligned compare closes, per compare symbol. */
  private withCompare = new Map<string, MarketSeries>();
  private compares = new Map<string, { candles: readonly CandleLike[] | null; error: string | null; release: () => void }>();

  private scheduled = false;
  private disposed = false;
  private unsubscribe: (() => void) | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private uninstallInspector: (() => void) | null = null;

  constructor(private readonly chart: IChartApi, private readonly app: AppStore, private readonly container: HTMLElement) {}

  /* ---------------------------------------------------------------------------------------------
   * Lifecycle
   * ------------------------------------------------------------------------------------------- */

  start() {
    this.unsubscribe = this.app.subscribe(() => {
      if (this.app.getState().indicators !== this.state) this.schedule();
    });
    this.chart.subscribeCrosshairMove(this.onCrosshair);
    // Pane positions change with the container size; re-measure (and re-fit collapsed panes).
    this.resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => this.applyPanes()) : null;
    this.resizeObserver?.observe(this.container);
    // A pane separator drag ends with a pointerup: read the new sizes back into the workspace.
    this.container.addEventListener("pointerup", this.onPointerUp);
    this.uninstallInspector = installInspector(this);
    this.schedule();
  }

  dispose() {
    this.disposed = true;
    this.unsubscribe?.();
    this.chart.unsubscribeCrosshairMove(this.onCrosshair);
    this.resizeObserver?.disconnect();
    this.container.removeEventListener("pointerup", this.onPointerUp);
    this.uninstallInspector?.();
    for (const c of this.compares.values()) c.release();
    this.compares.clear();
    // The chart itself is removed by its owner; series go with it.
    this.runtimes.clear();
  }

  /** The candle series was (re)created: rebuild so indicators draw above it. */
  setMainSeries(series: ISeriesApi<SeriesType, Time>) {
    this.mainSeries = series;
    this.mainGeneration++;
    this.schedule();
  }

  setMarket(input: MarketInput) {
    const key = `${input.instrumentId}|${input.timeframe}`;
    if (this.market?.candles === input.candles && this.dataKey === key && this.market.pricePrecision === input.pricePrecision) return;
    const precisionChanged = this.market?.pricePrecision !== input.pricePrecision;
    this.market = input;
    this.dataKey = key;
    this.base = toMarketSeries(input.candles);
    this.withCompare.clear();
    this.time = { times: this.base.time, length: this.base.length, interval: typicalInterval(this.base.time) };
    dataLog(`dataset ${key}: ${this.base.length} bars, interval ${this.time.interval}s`);
    if (precisionChanged) this.builtGeneration = -1; // price formatters capture the precision
    this.schedule();
  }

  /** Run reconcile once at the end of the current tick, however many inputs changed. */
  private schedule() {
    if (this.scheduled || this.disposed) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (!this.disposed) this.reconcile();
    });
  }

  /* ---------------------------------------------------------------------------------------------
   * Reconcile
   * ------------------------------------------------------------------------------------------- */

  private reconcile() {
    const state = this.app.getState().indicators;
    this.state = state;
    if (!this.mainSeries) return;
    const status: Record<string, InstanceStatus> = {};
    const ctx = { intervalSec: this.time.interval };
    const lastBarOpen = this.base.length > 0 && this.base.time[this.base.length - 1] + this.time.interval > Date.now() / 1000;

    // 1. Calculations.
    const live = new Set<string>();
    for (const id of state.order) {
      const inst = state.byId[id];
      const def = inst && getIndicator(inst.type);
      if (!inst) continue;
      if (!def) {
        status[id] = { state: "unavailable", message: `"${inst.type}" isn't available in this version of SaysTicks`, bars: 0, warmupBars: 0, firstValid: -1, checkpoints: 0, seriesCount: 0 };
        continue;
      }
      live.add(id);
      const calcKey = `${this.dataKey}|${JSON.stringify(inst.params)}`;
      let rt = this.runtimes.get(id);
      if (!rt || rt.calcKey !== calcKey) {
        const calc = this.cacheTake(`${id}|${calcKey}`) ?? new IndicatorCalculator(def, inst.params, { label: id });
        if (rt) this.cachePut(`${id}|${rt.calcKey}`, rt.calc);
        rt = { inst, def, calc, calcKey, fed: null, renderer: rt?.renderer ?? null, drawnInst: rt?.drawnInst ?? null, layoutKey: rt?.layoutKey ?? "", stats: null };
        this.runtimes.set(id, rt);
      }
      const series = this.seriesFor(def, inst);
      rt.calc.lastBarOpen = lastBarOpen;
      if (rt.fed !== series) {
        rt.stats = rt.calc.update(series, ctx);
        rt.fed = series;
      } else rt.stats = null; // nothing new to draw
      status[id] = this.statusOf(rt, def, inst);
    }
    // Forget runtimes of removed indicators (their series are removed in the rebuild/cleanup below).
    for (const [id, rt] of this.runtimes) {
      if (!live.has(id)) {
        rt.renderer?.dispose();
        this.runtimes.delete(id);
        log(`removed ${id}`);
      }
    }
    this.releaseUnusedCompares(state);

    // 2. Series: rebuild on layout change, else update in place.
    const paneIndex = (paneId: string) => (paneId === MAIN_PANE ? 0 : 1 + state.panes.findIndex((p) => p.id === paneId));
    const ordered = this.orderedRuntimes(state, paneIndex);
    const layoutKeys = ordered.map((rt) => IndicatorRenderer.layoutKey(rt.inst, paneIndex(rt.inst.paneId), this.scaleIdFor(rt)));
    const needRebuild = this.builtGeneration !== this.mainGeneration || ordered.some((rt, i) => !rt.renderer || rt.layoutKey !== layoutKeys[i]) || this.paneCountMismatch(state);
    if (needRebuild) this.rebuild(ordered, layoutKeys, paneIndex);
    else {
      for (const rt of ordered) {
        if (rt.renderer && rt.drawnInst !== rt.inst) {
          rt.renderer.applyStyles(rt.inst);
          rt.drawnInst = rt.inst;
        }
        if (rt.stats && rt.stats.processed > 0) rt.renderer?.setData(rt.calc.result, this.time, rt.stats);
        else if (rt.stats && rt.stats.mode === "none" && rt.calc.result.length !== this.time.length) rt.renderer?.setData(rt.calc.result, this.time, null);
      }
    }
    // 3. Panes.
    this.applyPanes();
    for (const rt of ordered) status[rt.inst.id] = { ...status[rt.inst.id], seriesCount: rt.renderer?.seriesCount ?? 0 };
    this.view.set({ status, lastIndex: this.base.length - 1, dataVersion: this.view.getSnapshot().dataVersion + 1 });
  }

  /** Runtimes in drawing order: main pane first, then panes top to bottom; display order within. */
  private orderedRuntimes(state: IndicatorsState, paneIndex: (id: string) => number): Runtime[] {
    const list: Runtime[] = [];
    for (const id of state.order) {
      const rt = this.runtimes.get(id);
      if (rt) {
        rt.inst = state.byId[id];
        list.push(rt);
      }
    }
    return list.sort((a, b) => paneIndex(a.inst.paneId) - paneIndex(b.inst.paneId));
  }

  private paneCountMismatch(state: IndicatorsState): boolean {
    const used = new Set(state.order.map((id) => state.byId[id]?.paneId).filter((p) => p && p !== MAIN_PANE));
    return this.chart.panes().length !== 1 + used.size;
  }

  /** Main-pane indicators that aren't in price units (e.g. Volume) get their own overlay scale. */
  private scaleIdFor(rt: Runtime): string {
    return rt.inst.paneId === MAIN_PANE && rt.def.scaleGroup !== "price" ? `ind-${rt.inst.id}` : "right";
  }

  /** Remove every indicator series and pane, then create them again in order. */
  private rebuild(ordered: Runtime[], layoutKeys: string[], paneIndex: (id: string) => number) {
    log(`rebuild: ${ordered.length} indicators`);
    for (const rt of this.runtimes.values()) {
      rt.renderer?.dispose();
      rt.renderer = null;
    }
    for (let i = this.chart.panes().length - 1; i >= 1; i--) this.chart.removePane(i);
    ordered.forEach((rt, i) => {
      const index = paneIndex(rt.inst.paneId);
      const scaleId = this.scaleIdFor(rt);
      try {
        rt.renderer = new IndicatorRenderer(rt.inst, rt.def, { chart: this.chart, paneIndex: index, priceScaleId: scaleId, pricePrecision: this.market?.pricePrecision ?? 2 });
        if (scaleId !== "right") this.chart.panes()[index]?.priceScale(scaleId).applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });
        rt.renderer.setData(rt.calc.result, this.time, null);
        rt.drawnInst = rt.inst;
        rt.layoutKey = layoutKeys[i];
      } catch (err) {
        // A rendering problem in one indicator must not break the others (SRS §18).
        log.error(`could not draw ${rt.inst.id} (${rt.def.id})`, err);
        rt.renderer = null;
      }
    });
    this.builtGeneration = this.mainGeneration;
  }

  /* ---------------------------------------------------------------------------------------------
   * Data helpers
   * ------------------------------------------------------------------------------------------- */

  /** The dataset an instance calculates on: the chart's bars, plus a compare symbol if it needs one. */
  private seriesFor(def: IndicatorDefinition, inst: IndicatorInstance): MarketSeries {
    if (!def.compareParam || !this.market) return this.base;
    const symbol = String(inst.params[def.compareParam]);
    const key = `${symbol}|${this.market.timeframe}`;
    const entry = this.compares.get(key) ?? this.requestCompare(symbol, this.market.timeframe, key);
    const cached = this.withCompare.get(key);
    if (cached) return cached;
    const series: MarketSeries = { ...this.base, compare: entry.candles ? alignCloses(this.base.time, entry.candles) : new Float64Array(this.base.length).fill(NaN) };
    if (entry.candles) this.withCompare.set(key, series);
    return series;
  }

  /** Load another instrument's candles through the same RTK Query cache the chart uses. */
  private requestCompare(symbol: string, timeframe: Timeframe, key: string) {
    dataLog(`loading compare symbol ${key}`);
    const sub = this.app.dispatch(marketApi.endpoints.getCandles.initiate({ instrumentId: symbol, timeframe }));
    const entry = { candles: null as readonly CandleLike[] | null, error: null as string | null, release: () => sub.unsubscribe() };
    this.compares.set(key, entry);
    sub
      .unwrap()
      .then((candles) => {
        entry.candles = candles;
        this.withCompare.delete(key);
        dataLog(`compare symbol ${key}: ${candles.length} bars`);
      })
      .catch((err) => {
        entry.error = typeof err === "string" ? err : "Couldn't load the compare symbol";
        dataLog.warn(`compare symbol ${key} failed`, err);
      })
      .finally(() => this.schedule());
    return entry;
  }

  private releaseUnusedCompares(state: IndicatorsState) {
    const needed = new Set<string>();
    for (const id of state.order) {
      const inst = state.byId[id];
      const def = inst && getIndicator(inst.type);
      if (def?.compareParam && this.market) needed.add(`${inst.params[def.compareParam]}|${this.market.timeframe}`);
    }
    for (const [key, c] of this.compares) {
      if (!needed.has(key)) {
        c.release();
        this.compares.delete(key);
        this.withCompare.delete(key);
      }
    }
  }

  private statusOf(rt: Runtime, def: IndicatorDefinition, inst: IndicatorInstance): InstanceStatus {
    const calc = rt.calc;
    const bars = this.base.length;
    const warmupBars = def.warmup(inst.params);
    const firstValid = calc.firstValid(0) >= 0 ? calc.firstValid(0) : def.outputs.reduce((m, _o, k) => (m >= 0 ? m : calc.firstValid(k)), -1);
    const base: InstanceStatus = { state: "ok", calc: calc.stats, bars, warmupBars, firstValid, checkpoints: calc.checkpointCount, seriesCount: rt.renderer?.seriesCount ?? 0 };
    if (calc.error) return { ...base, state: "error", message: calc.error.message, detail: calc.error.stack, errorAtBar: calc.error.atBar };
    if (def.compareParam && this.market) {
      const c = this.compares.get(`${inst.params[def.compareParam]}|${this.market.timeframe}`);
      if (c?.error) return { ...base, state: "error", message: `Compare symbol: ${c.error}` };
      if (!c?.candles) return { ...base, state: "loading", message: "Loading the compare symbol…" };
    }
    if (bars === 0) return { ...base, state: "loading", message: "Waiting for candles…" };
    if (firstValid < 0) {
      if (bars < warmupBars) return { ...base, state: "warmup", message: `Needs ${warmupBars} bars of history; ${bars} loaded` };
      const needsVolume = def.category === "volume" || def.id === "vwma";
      return { ...base, state: "empty", message: needsVolume ? "No volume data for this symbol" : "No values for this data" };
    }
    if (bars < warmupBars) return { ...base, state: "warmup", message: `Only ${bars} bars loaded; ${warmupBars} are needed for fully settled values` };
    return base;
  }

  /* ---------------------------------------------------------------------------------------------
   * Panes
   * ------------------------------------------------------------------------------------------- */

  /** Apply sizes, collapse and visibility to the chart's panes, then measure them for legends. */
  private applyPanes() {
    const state = this.state;
    if (!state || this.disposed) return;
    const panes = this.chart.panes();
    panes[0]?.setStretchFactor(state.mainSize);
    // Total height available to panes, to turn "28px" into a stretch factor for collapsed panes.
    let total = 0;
    // A pane created in this same tick has no size yet; it gets measured on the next layout pass.
    for (const pane of panes) total += pane.getHeight() || 0;
    const visible = state.panes.filter((p) => p.visible);
    const expandedSum = state.mainSize + visible.filter((p) => !p.collapsed).reduce((s, p) => s + p.size, 0);
    const collapsedCount = visible.filter((p) => p.collapsed).length;
    const collapsedFactor = total > COLLAPSED_PX * (collapsedCount + 1) ? (COLLAPSED_PX * expandedSum) / (total - COLLAPSED_PX * collapsedCount) : 0.05;
    state.panes.forEach((p, i) => {
      const pane = panes[i + 1];
      if (!pane) return;
      pane.setVisible(p.visible);
      pane.setStretchFactor(p.collapsed ? collapsedFactor : p.size);
      // Note: the price scale can't be hidden for one pane only (Lightweight Charts lays out every
      // pane with the same axes and fails otherwise), so a collapsed pane keeps an empty scale strip.
    });
    // Hide series in collapsed or hidden panes.
    for (const rt of this.runtimes.values()) {
      const pane = state.panes.find((p) => p.id === rt.inst.paneId);
      rt.renderer?.setShown(!pane || (pane.visible && !pane.collapsed));
    }
    this.measure();
    // The chart lays out new panes on its next frame: measure again once that has happened.
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => requestAnimationFrame(() => !this.disposed && this.measure()));
  }

  /** Pane positions relative to the chart container (legends are placed with these). */
  private measure() {
    const state = this.state;
    if (!state) return;
    const box = this.container.getBoundingClientRect();
    const layout: PaneLayout[] = [];
    this.chart.panes().forEach((pane, i) => {
      const el = pane.getHTMLElement();
      if (!el) return;
      const r = el.getBoundingClientRect();
      const paneId = i === 0 ? MAIN_PANE : state.panes[i - 1]?.id;
      if (paneId) layout.push({ paneId, index: i, top: r.top - box.top, height: r.height });
    });
    this.view.set({ layout });
  }

  /** After a separator drag, store the new relative pane sizes (SRS §7.3 resize, configure height). */
  private onPointerUp = () => {
    const state = this.state;
    if (!state || state.panes.length === 0) return;
    requestAnimationFrame(() => {
      const panes = this.chart.panes();
      const main = panes[0]?.getStretchFactor();
      if (!main) return;
      const sizes: Record<string, number> = {};
      let changed = Math.abs(main - state.mainSize) / state.mainSize > 0.01;
      state.panes.forEach((p, i) => {
        const f = panes[i + 1]?.getStretchFactor();
        if (f === undefined || p.collapsed || !p.visible) return;
        sizes[p.id] = f;
        if (Math.abs(f - p.size) / p.size > 0.01) changed = true;
      });
      if (changed) this.app.dispatch(setPaneSizes({ mainSize: main, sizes }));
      this.measure();
    });
  };

  private onCrosshair = (p: MouseEventParams) => {
    this.view.set({ crosshair: p.logical !== undefined && p.point ? Math.round(p.logical) : null });
  };

  /* ---------------------------------------------------------------------------------------------
   * Cache (calculators for recently used datasets)
   * ------------------------------------------------------------------------------------------- */

  private cacheTake(key: string): IndicatorCalculator | undefined {
    const c = this.cache.get(key);
    if (c) this.cache.delete(key);
    return c;
  }

  private cachePut(key: string, calc: IndicatorCalculator) {
    this.cache.set(key, calc);
    while (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
  }

  /* ---------------------------------------------------------------------------------------------
   * Read access for legends, panel and the debug inspector
   * ------------------------------------------------------------------------------------------- */

  /** Legend values of an instance at a logical index (null = latest bar). */
  legendValues(id: string, logical: number | null) {
    const rt = this.runtimes.get(id);
    if (!rt?.renderer) return [];
    return rt.renderer.legendValues(logical ?? this.base.length - 1);
  }

  /** Internal view for the inspector (not used by the UI), in display order. */
  debugRuntimes(): Map<string, Runtime> {
    const ordered = new Map<string, Runtime>();
    for (const id of this.state?.order ?? []) {
      const rt = this.runtimes.get(id);
      if (rt) ordered.set(id, rt);
    }
    return ordered;
  }

  debugData() {
    return { dataKey: this.dataKey, bars: this.base.length, interval: this.time.interval, base: this.base, cacheSize: this.cache.size, compares: [...this.compares.keys()] };
  }

  /** Force a full recalculation (inspector). */
  recompute(id?: string) {
    for (const [rid, rt] of this.runtimes) {
      if (id && rid !== id) continue;
      rt.calc.reset();
      rt.renderer?.setData(rt.calc.result, this.time, null);
    }
    this.schedule();
  }

  /** Re-run reconcile now (inspector). */
  refresh() {
    this.builtGeneration = -1;
    this.schedule();
  }
}
