import { chartPalette } from "@/config/theme";
import type { IChartApi, ISeriesApi, MouseEventParams, SeriesType, Time } from "lightweight-charts";
import { createLogger } from "@/lib/indicators/core/debug";
import { PriceActionEngine, counts, query, structureBias, type PAObject, type PriceActionSettings, type RawCandle, type StoreData } from "@/lib/priceaction";
import type { AppStore } from "@/store/store";
import { PriceActionOverlay } from "./PriceActionOverlay";
import { installPriceActionInspector } from "./inspector";

/**
 * Price Action Engine — chart integration (Price Action SRS §18.4, §20, §22.1).
 *
 *   candles + instrument + timeframe ─> PriceActionEngine (one per instrument|timeframe, cached)
 *   Redux priceAction settings ───────> what the overlay draws
 *   chart clicks ─────────────────────> object inspector (SRS §18.5)
 *
 * - Nothing is calculated while price action is switched off.
 * - Calculation is deferred to a timer so the candles paint first; afterwards updates are
 *   incremental (SRS §20 "should not block chart interactions").
 * - The forming candle is decided with the real clock, and a timer re-checks when it should close,
 *   so it becomes confirmed even if no new data arrives.
 * - A failing engine never breaks the chart: errors are caught, logged and shown in the panel.
 */

export interface PriceActionView {
  /** Recalculation finished: counters and status for the panel. */
  version: number;
  summary: {
    enabled: boolean;
    dataKey: string;
    bars: number;
    processed: number;
    ms: number;
    mode: string;
    counts: Record<string, { total: number; live: number }>;
    developing: number;
    bias: { internal: string; external: string };
    dataProblems: number;
    gaps: number;
    errors: { detector: string; message: string; atBar: number }[];
    lastCorrection: string | null;
  } | null;
  /** Object opened in the inspector. */
  selected: PAObject | null;
  /** Newest events (BOS, CHoCH, sweeps...) for the panel list. */
  recent: PAObject[];
}

class ViewStore {
  private snap: PriceActionView = { version: 0, summary: null, selected: null, recent: [] };
  private listeners = new Set<() => void>();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.snap;
  set(patch: Partial<PriceActionView>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }
}

/** Shared by the chart adapter, the panel and the inspector popover (one chart per page). */
export const priceActionView = new ViewStore();

/** The adapter of the chart on screen, so the panel can scroll to and select objects. */
let current: PriceActionAdapter | null = null;
export const revealPriceAction = (obj: PAObject) => current?.reveal(obj);
export const selectPriceAction = (obj: PAObject | null) => current?.select(obj);
const register = (a: PriceActionAdapter | null) => {
  current = a;
};

export interface PAMarket {
  candles: readonly RawCandle[];
  instrumentId: string;
  timeframe: string;
  tick: number;
  assetClass: string;
}

const EVENT_KINDS = ["bos", "choch", "sweep", "session-event"] as const;
/** Turn on with localStorage "backtrace:debug" = "priceaction" (or __backtrace.priceAction.debug()). */
const log = createLogger("priceaction");

export class PriceActionAdapter {
  private overlay: PriceActionOverlay;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private market: PAMarket | null = null;
  private engines = new Map<string, PriceActionEngine>();
  private engine: PriceActionEngine | null = null;
  private settings: PriceActionSettings;
  private unsubscribe: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private uninstall: (() => void) | null = null;
  private disposed = false;

  constructor(private readonly chart: IChartApi, private readonly app: AppStore) {
    this.settings = app.getState().priceAction;
    this.overlay = new PriceActionOverlay({
      store: () => this.engine?.displayStore ?? null,
      settings: () => this.settings,
      series: () => this.series,
      labelColor: () => chartPalette(this.app.getState().ui.theme).label,
    });
  }

  start() {
    this.chart.panes()[0]?.attachPrimitive(this.overlay);
    this.unsubscribe = this.app.subscribe(() => {
      const next = this.app.getState().priceAction;
      if (next === this.settings) return;
      const turnedOn = next.enabled && !this.settings.enabled;
      this.settings = next;
      if (turnedOn) this.schedule();
      if (!next.enabled) priceActionView.set({ selected: null });
      this.publish();
      this.overlay.update();
    });
    this.chart.subscribeClick(this.onClick);
    this.uninstall = installPriceActionInspector(this);
    register(this);
    this.schedule();
  }

  dispose() {
    this.disposed = true;
    if (current === this) register(null);
    if (this.timer) clearTimeout(this.timer);
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.unsubscribe?.();
    this.chart.unsubscribeClick(this.onClick);
    this.uninstall?.();
    try {
      this.chart.panes()[0]?.detachPrimitive(this.overlay);
    } catch {
      // chart already removed
    }
  }

  /** The candle series (for price -> y). Panes keep their primitives, so only the series changes. */
  setMainSeries(series: ISeriesApi<SeriesType, Time>) {
    this.series = series;
    // A remount can recreate pane 0's widgets; make sure the overlay is attached there.
    try {
      this.chart.panes()[0]?.detachPrimitive(this.overlay);
    } catch {
      // not attached yet
    }
    this.chart.panes()[0]?.attachPrimitive(this.overlay);
    this.overlay.update();
  }

  setMarket(m: PAMarket) {
    if (this.market && this.market.candles === m.candles && this.market.instrumentId === m.instrumentId && this.market.timeframe === m.timeframe) return;
    this.market = m;
    this.schedule();
  }

  /** Recalculate soon (after the chart has painted). */
  private schedule() {
    if (this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.recalculate();
    }, 0);
  }

  private recalculate() {
    const m = this.market;
    if (!m || !this.settings.enabled || this.disposed) return;
    const key = `${m.instrumentId}|${m.timeframe}`;
    let engine = this.engines.get(key);
    if (!engine) {
      engine = new PriceActionEngine({ symbol: m.instrumentId, timeframe: m.timeframe, tick: m.tick, assetClass: m.assetClass });
      this.engines.set(key, engine);
      // Keep the last few datasets (switching timeframes back and forth is then instant).
      while (this.engines.size > 4) this.engines.delete(this.engines.keys().next().value!);
    } else {
      this.engines.delete(key);
      this.engines.set(key, engine);
    }
    this.engine = engine;
    try {
      const info = engine.update(m.candles, Date.now() / 1000);
      log(`${key}: ${info.mode}, ${info.processed} candles from #${info.from} in ${info.ms.toFixed(1)}ms; ${engine.developing.length} developing`, info.correction ?? "");
    } catch (err) {
      // The engine isolates detector errors itself; this guards against anything unexpected.
      console.error("[priceaction] calculation failed", err);
    }
    this.scheduleClose(engine);
    this.publish();
    this.overlay.update();
  }

  /** Re-run when the forming candle's time is up, so it gets confirmed without new data. */
  private scheduleClose(engine: PriceActionEngine) {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    const bars = engine.candles;
    const last = bars[bars.length - 1];
    if (!last || last.complete) return;
    const ms = (last.time + engine.interval) * 1000 - Date.now() + 500;
    if (ms > 0 && ms < 24 * 3600 * 1000) this.closeTimer = setTimeout(() => this.recalculate(), ms);
  }

  private publish() {
    const e = this.engine;
    if (!e || !this.settings.enabled) {
      priceActionView.set({ summary: null, recent: [], version: priceActionView.getSnapshot().version + 1 });
      return;
    }
    const d = e.diagnostics();
    const structure = e.detectorState("structure") as Parameters<typeof structureBias>[0] | undefined;
    const recent = query(e.store, { kinds: [...EVENT_KINDS] }).slice(-40).reverse();
    const corr = e.lastCorrection;
    priceActionView.set({
      version: priceActionView.getSnapshot().version + 1,
      recent,
      summary: {
        enabled: true,
        dataKey: `${e.options.symbol}|${e.options.timeframe}`,
        bars: d.data.used,
        processed: d.processed,
        ms: d.last.ms,
        mode: d.last.mode,
        counts: counts(e.store),
        developing: d.developing,
        bias: structure ? structureBias(structure) : { internal: "undetermined", external: "undetermined" },
        dataProblems: d.data.invalid + d.data.outOfOrder + d.data.duplicates,
        gaps: d.data.gaps,
        errors: d.errors.map(({ detector, message, atBar }) => ({ detector, message, atBar })),
        lastCorrection: corr ? `candle ${corr.index}: +${corr.added.length} / −${corr.removed.length} / ~${corr.changed.length}` : null,
      },
    });
  }

  /** Clicking a detected object opens its details (only when no drawing was hit). */
  private onClick = (p: MouseEventParams) => {
    if (!this.settings.enabled || !p.point) return;
    const hit = this.overlay.objectAt(p.point.x, p.point.y);
    this.select(hit);
  };

  select(obj: PAObject | null) {
    this.overlay.highlight(obj?.id ?? null);
    priceActionView.set({ selected: obj });
  }

  /** Scroll the chart so an object is in view, and select it (panel event list). */
  reveal(obj: PAObject) {
    const ts = this.chart.timeScale();
    const r = ts.getVisibleLogicalRange();
    const span = r ? r.to - r.from : 100;
    if (!r || obj.confirmedIndex < r.from || obj.confirmedIndex > r.to) ts.setVisibleLogicalRange({ from: obj.confirmedIndex - span * 0.7, to: obj.confirmedIndex + span * 0.3 });
    this.select(obj);
  }

  /* Debug access (inspector) ------------------------------------------------------------------ */

  debugEngine(): PriceActionEngine | null {
    return this.engine;
  }
  debugMarket(): PAMarket | null {
    return this.market;
  }
  debugStore(): StoreData | null {
    return this.engine?.displayStore ?? null;
  }
  recalculateNow() {
    this.recalculate();
  }
  dropCache() {
    this.engines.clear();
    this.engine = null;
    this.recalculate();
  }
}
