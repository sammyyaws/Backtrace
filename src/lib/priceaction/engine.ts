import { DEFAULT_CONFIG, calendarFor, type PriceActionConfig } from "./config";
import { firstDifference, normalise, type RawCandle } from "./data";
import type { Bus, Detector, StepContext } from "./detector";
import { fvg } from "./detectors/fvg";
import { liquidity } from "./detectors/liquidity";
import { patterns } from "./detectors/patterns";
import { periodLevels, sessions } from "./detectors/periods";
import { structure } from "./detectors/structure";
import { supportResistance } from "./detectors/supportResistance";
import { swings } from "./detectors/swings";
import { orderBlocks, supplyDemand } from "./detectors/zones";
import type { Refusal } from "./lifecycle";
import { counts, emptyStore, query, type Query, type StoreData } from "./store";
import type { DataReport, PABar, PAObject } from "./types";

/**
 * Price Action Engine — the orchestrator (Price Action SRS §2.2, §3.3, §19, §20, §23).
 *
 *   candles ─ normalise() ─> completed candles ─ one at a time ─> detectors in a fixed order
 *                                                                  └─> store (Layer 2) + lifecycle (Layer 3)
 *            the forming candle ─────────────> preview on a COPY ─> "developing" objects
 *
 * NON-REPAINTING (SRS §19): only COMPLETED candles change the confirmed store. The forming candle is
 * processed on a throwaway copy, and whatever it creates is reported separately as `developing`.
 * When it closes, it is processed for real; a developing object either gets confirmed then or vanishes.
 *
 * INCREMENTAL (SRS §20): the engine keeps a copy of its whole state every CHECKPOINT_EVERY candles.
 *   - new candles: continue from the current state;
 *   - a corrected older candle: restore the checkpoint before it and redo from there, then record a
 *     CorrectionTrace listing exactly which detections were added, removed or changed (SRS §19.3);
 *   - replay (`seek`): restore the checkpoint before the position, or continue forward.
 * Because detectors only see past candles, "replay up to bar N" equals "the history known at bar N"
 * (SRS §24.7; tests check that a batch run and a candle-by-candle run give identical results).
 *
 * ISOLATION (SRS §23): a detector that throws is switched off for the rest of the calculation and
 * its error is recorded with the candle it failed on. The other detectors carry on; the chart never
 * crashes. The next full recalculation tries it again.
 */

/** Detectors in the order they run. Later ones may use signals from earlier ones on the same candle. */
export const DETECTORS: Detector[] = [swings, structure, liquidity, fvg, orderBlocks, supplyDemand, supportResistance, periodLevels, sessions, patterns] as Detector[];

const CHECKPOINT_EVERY = 128;
/** Candles kept for detectors that look back (order-block search, swings, patterns). */
const HISTORY = 64;

interface EngineState {
  det: Record<string, unknown>;
  store: StoreData;
  /** Most recent completed candles, oldest first. */
  history: PABar[];
  /** Detectors switched off after an error in this calculation. */
  failed: Record<string, string>;
}

export interface EngineOptions {
  symbol: string;
  timeframe: string;
  tick: number;
  assetClass: string;
  config?: PriceActionConfig;
  checkpointEvery?: number;
  detectors?: Detector[];
}

export interface CorrectionTrace {
  /** First changed candle. */
  index: number;
  time: number;
  added: string[];
  removed: string[];
  changed: string[];
}

export interface UpdateInfo {
  mode: "full" | "append" | "from-checkpoint" | "replay" | "none";
  /** First candle (re)processed. */
  from: number;
  processed: number;
  ms: number;
  correction?: CorrectionTrace;
}

export interface DetectorError {
  detector: string;
  message: string;
  stack?: string;
  atBar: number;
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

export class PriceActionEngine {
  readonly options: Required<Omit<EngineOptions, "config" | "detectors">> & { config: PriceActionConfig; detectors: Detector[] };
  private bars: PABar[] = [];
  private intervalSec = 0;
  private state: EngineState;
  /** Completed candles processed into `state`. */
  private pos = 0;
  private checkpoints = new Map<number, EngineState>();
  private previewStore: StoreData | null = null;

  report: DataReport = { received: 0, used: 0, duplicates: 0, outOfOrder: 0, invalid: 0, problems: [], gaps: 0, hasOpenCandle: false };
  /** Objects produced by the forming candle (and swing candidates). Not part of history. */
  developing: PAObject[] = [];
  errors: DetectorError[] = [];
  refusals: Refusal[] = [];
  last: UpdateInfo = { mode: "none", from: 0, processed: 0, ms: 0 };
  lastCorrection: CorrectionTrace | null = null;

  constructor(opts: EngineOptions) {
    this.options = {
      symbol: opts.symbol,
      timeframe: opts.timeframe,
      tick: opts.tick > 0 ? opts.tick : 1e-8,
      assetClass: opts.assetClass,
      checkpointEvery: opts.checkpointEvery ?? CHECKPOINT_EVERY,
      config: opts.config ?? DEFAULT_CONFIG,
      detectors: opts.detectors ?? DETECTORS,
    };
    this.state = this.freshState();
  }

  /* ---------------------------------------------------------------------------------------------
   * Public API
   * ------------------------------------------------------------------------------------------- */

  /**
   * Give the engine the latest candles. It validates them, works out what changed and processes only
   * that. `nowSec` decides whether the newest candle is still forming.
   */
  update(candles: readonly RawCandle[], nowSec: number, opts: { lastComplete?: boolean } = {}): UpdateInfo {
    const t0 = now();
    const norm = normalise(candles, this.options.tick, nowSec, { lastComplete: opts.lastComplete, gapFactor: this.options.config.gapFactor });
    this.report = norm.report;
    const completed = norm.bars.length - (norm.report.hasOpenCandle ? 1 : 0);
    const intervalChanged = this.intervalSec !== 0 && norm.intervalSec !== this.intervalSec;
    const firstRun = this.checkpoints.size === 0;
    const diff = firstDifference(this.bars.slice(0, this.pos), norm.bars.slice(0, completed));
    const from = firstRun || intervalChanged ? 0 : Math.min(diff, this.pos);
    this.bars = norm.bars;
    this.intervalSec = norm.intervalSec;

    let mode: UpdateInfo["mode"];
    let correction: CorrectionTrace | undefined;
    if (from < this.pos || from === 0) {
      const before = from > 0 ? this.state.store : null;
      mode = from === 0 ? "full" : "from-checkpoint";
      const start = this.restore(from);
      const processed = this.run(start, completed);
      if (before) {
        correction = this.trace(before, from);
        this.lastCorrection = correction;
      }
      this.last = { mode, from: start, processed, ms: 0, correction };
    } else {
      const processed = this.run(this.pos, completed);
      mode = processed > 0 ? "append" : "none";
      this.last = { mode, from: this.pos - processed, processed, ms: 0 };
    }
    this.preview(norm.report.hasOpenCandle ? norm.bars[norm.bars.length - 1] : null);
    this.last.ms = now() - t0;
    return this.last;
  }

  /** Replay: results as known when only the first `position` candles had closed (SRS §19). */
  seek(position: number): UpdateInfo {
    const t0 = now();
    const target = Math.max(0, Math.min(position, this.bars.filter((b) => b.complete).length));
    let start = this.pos;
    if (target < this.pos) start = this.restore(target);
    const processed = this.run(start, target);
    this.preview(null);
    this.last = { mode: "replay", from: start, processed, ms: now() - t0 };
    return this.last;
  }

  /** Confirmed detections (the history). */
  get store(): StoreData {
    return this.state.store;
  }

  /** Confirmed detections plus the developing ones, as the chart should show them right now. */
  get displayStore(): StoreData {
    return this.previewStore ?? this.state.store;
  }

  /** Query confirmed history (renderer, panel, future backtester). */
  query(q: Query = {}): PAObject[] {
    return query(this.state.store, q);
  }

  /** Completed candles processed. */
  get position(): number {
    return this.pos;
  }

  get candles(): readonly PABar[] {
    return this.bars;
  }

  get interval(): number {
    return this.intervalSec;
  }

  /** Detector state (debug inspector). */
  detectorState(id: string): unknown {
    return structuredClone(this.state.det[id]);
  }

  diagnostics() {
    return {
      symbol: this.options.symbol,
      timeframe: this.options.timeframe,
      intervalSec: this.intervalSec,
      processed: this.pos,
      data: this.report,
      last: this.last,
      lastCorrection: this.lastCorrection,
      checkpoints: this.checkpoints.size,
      counts: counts(this.state.store),
      developing: this.developing.length,
      errors: this.errors,
      refusals: this.refusals.length,
      disabledDetectors: { ...this.state.failed },
    };
  }

  /* ---------------------------------------------------------------------------------------------
   * Internals
   * ------------------------------------------------------------------------------------------- */

  private freshState(): EngineState {
    const det: Record<string, unknown> = {};
    for (const d of this.options.detectors) det[d.id] = d.init(this.options.config);
    return { det, store: emptyStore(), history: [], failed: {} };
  }

  /** Restore the newest checkpoint at or before `index`; returns the candle to continue from. */
  private restore(index: number): number {
    let at = 0;
    for (const k of this.checkpoints.keys()) if (k <= index && k > at) at = k;
    for (const k of [...this.checkpoints.keys()]) if (k > at) this.checkpoints.delete(k);
    if (at === 0) {
      this.state = this.freshState();
      this.errors = [];
      this.refusals = [];
      this.checkpoints.clear();
    } else this.state = structuredClone(this.checkpoints.get(at)!);
    this.pos = at;
    return at;
  }

  /** Process completed candles [from, to). */
  private run(from: number, to: number): number {
    for (let i = from; i < to; i++) {
      if (i % this.options.checkpointEvery === 0 && !this.checkpoints.has(i)) this.checkpoints.set(i, structuredClone(this.state));
      this.step(this.state, this.bars[i], false);
    }
    this.pos = to;
    return Math.max(0, to - from);
  }

  /** Run every detector on one candle. */
  private step(state: EngineState, bar: PABar, developing: boolean): void {
    state.history.push(bar);
    if (state.history.length > HISTORY) state.history.shift();
    const ctx = this.context(state, developing);
    for (const d of this.options.detectors) {
      if (state.failed[d.id]) continue;
      try {
        d.onBar(state.det[d.id], bar, ctx);
      } catch (err) {
        this.fail(state, d, err, bar.index, developing);
      }
    }
  }

  private context(state: EngineState, developing: boolean): StepContext {
    const h = state.history;
    const cfg = this.options.config;
    // Average range of the candles BEFORE the current one.
    let sum = 0, n = 0;
    for (let k = h.length - 2; k >= 0 && n < cfg.avgRangeLength; k--, n++) sum += h[k].high - h[k].low;
    const bus: Bus = { swings: [], breaks: [] };
    return {
      cfg,
      store: state.store,
      bus,
      symbol: this.options.symbol,
      timeframe: this.options.timeframe,
      intervalSec: this.intervalSec,
      tick: this.options.tick,
      calendar: calendarFor(cfg, this.options.assetClass),
      avgRange: n === cfg.avgRangeLength ? sum / n : NaN,
      developing,
      recent: (ago: number) => h[h.length - 1 - ago],
      refusals: this.refusals,
    };
  }

  private fail(state: EngineState, d: Detector, err: unknown, atBar: number, developing: boolean) {
    const e = err instanceof Error ? err : new Error(String(err));
    state.failed[d.id] = e.message;
    if (!developing) this.errors.push({ detector: d.id, message: e.message, stack: e.stack, atBar });
    console.error(`[priceaction] detector "${d.id}" failed at candle ${atBar}${developing ? " (forming candle)" : ""}: ${e.message}`, err);
  }

  /**
   * Developing objects: process the forming candle (if any) on a copy of the state, then let
   * detectors add candidates. Everything new in the copy is "developing".
   */
  private preview(open: PABar | null) {
    const hasHooks = this.options.detectors.some((d) => d.preview);
    if (!open && !hasHooks) {
      this.developing = [];
      this.previewStore = null;
      return;
    }
    const copy = structuredClone(this.state);
    if (open) this.step(copy, open, true);
    const ctx = this.context(copy, true);
    for (const d of this.options.detectors) {
      if (!d.preview || copy.failed[d.id]) continue;
      try {
        d.preview(copy.det[d.id], ctx);
      } catch (err) {
        this.fail(copy, d, err, open?.index ?? this.pos - 1, true);
      }
    }
    const confirmed = this.state.store.objects;
    this.developing = copy.store.order.filter((id) => !confirmed[id]).map((id) => {
      const o = copy.store.objects[id];
      o.developing = true;
      return o;
    });
    // Show confirmed objects as they are (not as the forming candle would change them) plus the new ones.
    const display = structuredClone(this.state.store);
    for (const o of this.developing) {
      display.objects[o.id] = o;
      (display.byKind[o.kind] ??= []).push(o.id);
      display.order.push(o.id);
    }
    this.previewStore = display;
  }

  /** Which confirmed detections differ after a recalculation from `index` (SRS §19.3). */
  private trace(before: StoreData, index: number): CorrectionTrace {
    const after = this.state.store;
    const sig = (o: PAObject) => `${o.type}|${o.status}|${o.price}|${o.upper}|${o.lower}|${o.endIndex}|${o.confirmedIndex}`;
    const added: string[] = [], removed: string[] = [], changed: string[] = [];
    for (const id of Object.keys(after.objects)) {
      const old = before.objects[id];
      if (!old) added.push(id);
      else if (sig(old) !== sig(after.objects[id])) changed.push(id);
    }
    for (const id of Object.keys(before.objects)) if (!after.objects[id]) removed.push(id);
    const trace = { index, time: this.bars[index]?.time ?? NaN, added, removed, changed };
    if (added.length || removed.length || changed.length) {
      console.info(`[priceaction] candle ${index} was corrected: ${added.length} detections added, ${removed.length} removed, ${changed.length} changed`, trace);
    }
    return trace;
  }
}
