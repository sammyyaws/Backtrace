import { firstDifference, newBar, readBar, EMPTY_SERIES } from "./data";
import { createLogger, describeError, now } from "./debug";
import type {
  Bar,
  CalcContext,
  CalcStats,
  CalculationResult,
  IndicatorDefinition,
  MarketSeries,
  OutputWriter,
  Params,
} from "./types";

/**
 * Indicator Engine — the calculator (SRS §9.2–9.4, §14).
 *
 * One IndicatorCalculator runs ONE indicator instance with ONE set of params over a dataset. It owns
 * that instance's calculation state, so instances never share or overwrite each other's state
 * (SRS §9.2-9, §9.4).
 *
 * How it stays fast and correct:
 *
 *   state[i]  = the indicator's state BEFORE bar i was processed.
 *
 *   - Checkpoints: a copy of the state is kept every CHECKPOINT_EVERY bars, plus one just before the
 *     last bar. To recalculate from bar k we restore the nearest checkpoint <= k and replay from
 *     there, instead of from bar 0 (SRS §9.3 "invalidate and recalculate affected values").
 *   - New candle appended  -> continue from the current state ("append", O(new bars)).
 *   - Last candle changed  -> restore the state before it and redo one bar ("update-last").
 *     This is what separates PROVISIONAL values (open candle) from CONFIRMED ones (SRS §14.2).
 *   - Older candle changed -> restore the checkpoint before it and redo from there.
 *   - Replay: `seek(position)` computes using only bars [0, position). Going back restores a
 *     checkpoint; going forward continues. Because `next()` only sees the current bar and its own
 *     state, a value can never depend on a later bar: no future leak by construction (SRS §14.1).
 *
 * Errors: if the indicator throws, the calculator catches it, clears the outputs to NaN, records
 * the error and keeps going on the next update. Other indicators are unaffected (SRS §18).
 */

const log = createLogger("indicators:calc");

/** Keep a state copy every N bars. 256 keeps memory small and any recompute under ~256 bars. */
export const CHECKPOINT_EVERY = 256;

export interface CalculatorOptions {
  /** Instance id, only used in log messages so a problem can be traced to one indicator. */
  label?: string;
  /** Override the checkpoint interval (tests use small values). */
  checkpointEvery?: number;
}

export interface CalcError {
  message: string;
  stack?: string;
  /** Bar index being processed when it failed (-1 if it failed in init). */
  atBar: number;
}

export class IndicatorCalculator<S = unknown> {
  readonly def: IndicatorDefinition<S>;
  readonly params: Params;
  private readonly label: string;
  private readonly every: number;

  private data: MarketSeries = EMPTY_SERIES;
  private ctx: CalcContext = { intervalSec: 60 };

  /** Bars processed so far (< data.length during replay). */
  private pos = 0;
  private state!: S;
  /** state-before-bar-i copies, keyed by i. Always contains 0. */
  private checkpoints = new Map<number, S>();

  // Output buffers. Allocated for the dataset length, so appends grow them.
  private values: Float64Array[] = [];
  private colors: Uint8Array[] = [];
  private breaks: Uint8Array[] = [];

  private bar: Bar = newBar();
  private writer: OutputWriter;
  /** Index of the bar being written (used by the writer). */
  private cur = 0;

  /** Whether the newest bar is still forming (its values are provisional). Set by the data owner. */
  lastBarOpen = false;
  /** Last error, or null when the last calculation succeeded. */
  error: CalcError | null = null;
  stats: CalcStats = { mode: "none", from: 0, processed: 0, ms: 0 };

  constructor(def: IndicatorDefinition<S>, params: Params, opts: CalculatorOptions = {}) {
    this.def = def;
    this.params = params;
    this.label = opts.label ?? def.id;
    this.every = Math.max(1, opts.checkpointEvery ?? CHECKPOINT_EVERY);
    // The writer closes over `this.cur`, so indicators can't write to any bar but the current one.
    this.writer = {
      set: (k, v) => {
        const arr = this.values[k];
        if (arr) arr[this.cur] = v === v && v !== Infinity && v !== -Infinity ? v : NaN;
      },
      color: (k, idx) => {
        const arr = this.colors[k];
        if (arr) arr[this.cur] = idx;
      },
      breakAt: (k) => {
        const arr = this.breaks[k];
        if (arr) arr[this.cur] = 1;
      },
    };
  }

  /* ---------------------------------------------------------------------------------------------
   * Public API
   * ------------------------------------------------------------------------------------------- */

  /**
   * Give the calculator the latest data. It works out what changed and recalculates only that.
   * `upTo` limits calculation to the first `upTo` bars (replay position); default = all bars.
   */
  update(data: MarketSeries, ctx: CalcContext, upTo = data.length): CalcStats {
    const t0 = now();
    const target = Math.max(0, Math.min(upTo, data.length));
    const ctxChanged = ctx.intervalSec !== this.ctx.intervalSec;
    const old = this.data;
    this.data = data;
    this.ctx = ctx;

    // Where do the old results stop being valid?
    let from: number;
    if (ctxChanged || this.checkpoints.size === 0) from = 0; // first run or a new timeframe
    else from = Math.min(firstDifference(old, data), this.pos);

    this.ensureCapacity(data.length);
    let mode: CalcStats["mode"];
    if (from === 0) mode = "full";
    else if (from === this.pos && target >= this.pos) mode = target === data.length && this.pos === old.length ? "append" : "replay";
    else if (from === data.length - 1 && from === old.length - 1) mode = "update-last";
    else mode = target < this.pos && from >= target ? "replay" : "from-checkpoint";

    const { start, processed } = this.runTo(Math.min(from, target), target);
    this.stats = { mode: processed === 0 && start === target ? "none" : mode, from: start, processed, ms: now() - t0 };
    log(this.label, this.stats.mode, `bars ${start}..${target - 1}`, `(${processed} processed, ${this.stats.ms.toFixed(2)}ms)`);
    return this.stats;
  }

  /** Replay: recalculate so results cover exactly the first `position` bars (SRS §14.1). */
  seek(position: number): CalcStats {
    return this.update(this.data, this.ctx, position);
  }

  /** Throw away everything and recalculate from bar 0 (inspector "recompute", tests). */
  reset(): CalcStats {
    this.checkpoints.clear();
    this.pos = 0;
    return this.update(this.data, this.ctx, this.data.length);
  }

  /** Read-only results for the renderer and legend. */
  get result(): CalculationResult {
    const length = this.pos;
    return {
      length,
      values: this.values,
      colors: this.colors,
      breaks: this.breaks,
      confirmedLength: this.lastBarOpen && length === this.data.length ? Math.max(0, length - 1) : length,
    };
  }

  /** Bars processed so far. */
  get position(): number {
    return this.pos;
  }

  /** Index of the first bar where output k has a value, or -1 (diagnostics: "first value at bar N"). */
  firstValid(k = 0): number {
    const arr = this.values[k];
    if (!arr) return -1;
    for (let i = 0; i < this.pos; i++) if (arr[i] === arr[i]) return i;
    return -1;
  }

  /** A deep copy of the current state, for the debug inspector. */
  inspectState(): unknown {
    return this.state === undefined ? undefined : structuredClone(this.state);
  }

  /** Number of saved checkpoints (diagnostics). */
  get checkpointCount(): number {
    return this.checkpoints.size;
  }

  /* ---------------------------------------------------------------------------------------------
   * Internals
   * ------------------------------------------------------------------------------------------- */

  /** Make sure output buffers can hold `n` bars, keeping existing values. */
  private ensureCapacity(n: number): void {
    const k = this.def.outputs.length;
    if (this.values.length === k && this.values[0].length >= n) return;
    const cap = Math.max(n, 16);
    const grow = <T extends Float64Array | Uint8Array>(old: T | undefined, make: (len: number) => T, fill?: number): T => {
      const next = make(cap);
      if (fill !== undefined) next.fill(fill);
      if (old) next.set(old.subarray(0, Math.min(old.length, cap)));
      return next;
    };
    for (let i = 0; i < k; i++) {
      this.values[i] = grow(this.values[i], (l) => new Float64Array(l), NaN);
      this.colors[i] = grow(this.colors[i], (l) => new Uint8Array(l));
      this.breaks[i] = grow(this.breaks[i], (l) => new Uint8Array(l));
    }
  }

  /**
   * Restore the newest checkpoint at or before `from`, then process bars up to `target` (exclusive).
   * Returns the bar it actually started from (a checkpoint can be earlier than `from`) and how many
   * bars were processed.
   */
  private runTo(from: number, target: number): { start: number; processed: number } {
    // 1. Pick a starting point.
    let start = 0;
    if (from > 0 && from === this.pos) {
      start = this.pos; // continue from the live state, nothing to restore
    } else {
      for (const i of this.checkpoints.keys()) if (i <= from && i > start) start = i;
      // Drop checkpoints that describe bars we are about to recalculate.
      for (const i of [...this.checkpoints.keys()]) if (i > start) this.checkpoints.delete(i);
      try {
        this.state = start === 0 || !this.checkpoints.has(start) ? this.freshState() : structuredClone(this.checkpoints.get(start)!);
        if (start === 0) this.checkpoints.set(0, structuredClone(this.state));
      } catch (err) {
        return { start, processed: this.fail(err, -1, target) };
      }
      this.pos = start;
    }

    // 2. Clear outputs from start on, so nothing stale survives (including past the new end).
    const k = this.def.outputs.length;
    const cap = this.values[0]?.length ?? 0;
    for (let o = 0; o < k; o++) {
      this.values[o].fill(NaN, start, cap);
      this.colors[o].fill(0, start, cap);
      this.breaks[o].fill(0, start, cap);
    }

    // 3. Step through the bars.
    const { def, params, ctx, data, bar, writer } = this;
    let i = start;
    try {
      for (; i < target; i++) {
        if (i % this.every === 0 && !this.checkpoints.has(i)) this.checkpoints.set(i, structuredClone(this.state));
        // Keep the state before the newest bar so a live update of that bar is a 1-bar redo.
        if (i === data.length - 1 && i > 0) this.checkpoints.set(i, structuredClone(this.state));
        this.cur = i;
        def.next(this.state, readBar(data, i, bar), writer, params, ctx);
      }
    } catch (err) {
      return { start, processed: this.fail(err, i, target) };
    }
    this.pos = target;
    this.error = null;
    return { start, processed: target - start };
  }

  private freshState(): S {
    return this.def.init(this.params, this.ctx);
  }

  /** Record a failure: outputs become NaN (nothing misleading is drawn) and the error is kept. */
  private fail(err: unknown, atBar: number, target: number): number {
    const { message, stack } = describeError(err);
    this.error = { message, stack, atBar };
    for (const arr of this.values) arr.fill(NaN);
    // Force a full recalculation next time, in case the state is now inconsistent.
    this.checkpoints.clear();
    this.pos = target;
    log.error(`${this.label} (${this.def.id}) failed at bar ${atBar}: ${message}`, err);
    return 0;
  }
}
