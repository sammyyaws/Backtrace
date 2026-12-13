import type { Bar, MaType, Source } from "./types";

/**
 * Indicator Engine — streaming building blocks (SRS §9.3 incremental calculations).
 *
 * Every indicator is built from these. Each block is:
 *   - a PLAIN state object (so the calculator can structuredClone it for checkpoints), plus
 *   - a function that feeds it one value and returns the current output.
 *
 * They all follow the same rules:
 *   - NaN in -> NaN out for that bar, and the bad value does NOT poison later bars where that is
 *     mathematically sensible (EMA keeps its last value, windows count missing values).
 *   - During warm-up (not enough values yet) the output is NaN.
 *   - Division by zero returns NaN (or a documented convention, e.g. RSI = 100 with no losses).
 *
 * Formulas match TradingView's Pine built-ins (ta.sma, ta.ema, ta.rma, ...) so results look
 * familiar to traders. Tests compare them with TA-Lib reference values.
 */

/* ------------------------------------------------------------------------------------------------
 * Price sources
 * --------------------------------------------------------------------------------------------- */

/** Value of a price source for a bar (SRS §5.1). "hlcc4" is the Weighted Close (H+L+2C)/4. */
export function sourceOf(bar: Bar, src: Source): number {
  switch (src) {
    case "open": return bar.open;
    case "high": return bar.high;
    case "low": return bar.low;
    case "close": return bar.close;
    case "hl2": return (bar.high + bar.low) / 2;
    case "hlc3": return (bar.high + bar.low + bar.close) / 3;
    case "ohlc4": return (bar.open + bar.high + bar.low + bar.close) / 4;
    case "hlcc4": return (bar.high + bar.low + 2 * bar.close) / 4;
  }
}

export const isNum = (v: number): boolean => v === v && v !== Infinity && v !== -Infinity;

/** a / b, or NaN when b is 0 or anything is missing (SRS §9.2-15). */
export const safeDiv = (a: number, b: number): number => (b === 0 || !isNum(a) || !isNum(b) ? NaN : a / b);

/* ------------------------------------------------------------------------------------------------
 * Window: the last `size` values (ring buffer)
 * --------------------------------------------------------------------------------------------- */

export interface Window {
  size: number;
  buf: number[];
  /** Next write position. */
  pos: number;
  /** Values pushed so far, capped at size. */
  count: number;
  /** How many NaNs are currently inside the window. */
  nans: number;
}

export const windowNew = (size: number): Window => ({ size: Math.max(1, size), buf: new Array(Math.max(1, size)).fill(NaN), pos: 0, count: 0, nans: 0 });

/** Push a value; returns the value that fell out of the window (NaN if none). */
export function windowPush(w: Window, v: number): number {
  const out = w.count === w.size ? w.buf[w.pos] : NaN;
  if (w.count === w.size && out !== out) w.nans--;
  if (v !== v) w.nans++;
  w.buf[w.pos] = v;
  w.pos = (w.pos + 1) % w.size;
  if (w.count < w.size) w.count++;
  return out;
}

/** Value `ago` pushes back (0 = latest). NaN if not available. */
export function windowAgo(w: Window, ago: number): number {
  if (ago < 0 || ago >= w.count) return NaN;
  return w.buf[(w.pos - 1 - ago + w.size * 2) % w.size];
}

/** True once the window is full and contains no missing values. */
export const windowReady = (w: Window): boolean => w.count === w.size && w.nans === 0;

/** Visit values oldest -> newest. */
export function windowEach(w: Window, fn: (v: number, i: number) => void): void {
  const start = w.count === w.size ? w.pos : 0;
  for (let i = 0; i < w.count; i++) fn(w.buf[(start + i) % w.size], i);
}

/* ------------------------------------------------------------------------------------------------
 * History: value of a series N bars ago (x[n] in Pine)
 * --------------------------------------------------------------------------------------------- */

/** Keeps the last `depth`+1 values so `historyAgo(h, n)` works for n <= depth. */
export const historyNew = (depth: number): Window => windowNew(depth + 1);
export const historyPush = windowPush;
export const historyAgo = windowAgo;

/* ------------------------------------------------------------------------------------------------
 * Rolling statistics over a window
 * --------------------------------------------------------------------------------------------- */

/** Simple moving average with a rolling sum (SRS §9.3 "SMA should use a rolling sum"). */
export interface Sma { w: Window; sum: number; pushes: number }
export const smaNew = (len: number): Sma => ({ w: windowNew(len), sum: 0, pushes: 0 });
export function smaNext(s: Sma, v: number): number {
  const out = windowPush(s.w, v);
  if (isNum(v)) s.sum += v;
  if (isNum(out)) s.sum -= out;
  // Adding and subtracting floats slowly drifts; recompute exactly now and then (SRS §9.2-10 precision).
  if (++s.pushes % 512 === 0) {
    let exact = 0;
    windowEach(s.w, (x) => { if (isNum(x)) exact += x; });
    s.sum = exact;
  }
  return windowReady(s.w) ? s.sum / s.w.size : NaN;
}

/** Rolling sum (NaN until the window is full and complete). */
export interface Sum { sma: Sma }
export const sumNew = (len: number): Sum => ({ sma: smaNew(len) });
export function sumNext(s: Sum, v: number): number {
  const m = smaNext(s.sma, v);
  return isNum(m) ? m * s.sma.w.size : NaN;
}

/**
 * Population standard deviation over the window, like Pine's ta.stdev (biased).
 * Two-pass over the window for accuracy: prices like 60 000 squared lose precision in E[x²]-E[x]².
 */
export interface Stdev { w: Window }
export const stdevNew = (len: number): Stdev => ({ w: windowNew(len) });
export function stdevNext(s: Stdev, v: number): number {
  windowPush(s.w, v);
  return windowStdev(s.w);
}
export function windowMean(w: Window): number {
  if (!windowReady(w)) return NaN;
  let sum = 0;
  windowEach(w, (x) => (sum += x));
  return sum / w.size;
}
export function windowStdev(w: Window): number {
  const mean = windowMean(w);
  if (!isNum(mean)) return NaN;
  let ss = 0;
  windowEach(w, (x) => (ss += (x - mean) * (x - mean)));
  return Math.sqrt(ss / w.size);
}

/** Highest / lowest value in the window (NaN until full). */
export function windowMax(w: Window): number {
  if (!windowReady(w)) return NaN;
  let m = -Infinity;
  windowEach(w, (x) => { if (x > m) m = x; });
  return m;
}
export function windowMin(w: Window): number {
  if (!windowReady(w)) return NaN;
  let m = Infinity;
  windowEach(w, (x) => { if (x < m) m = x; });
  return m;
}
/** Bars since the highest / lowest value in the window (0 = latest). Ties pick the most recent. */
export function windowArgMaxAgo(w: Window): number {
  if (!windowReady(w)) return NaN;
  let best = -Infinity, at = 0;
  windowEach(w, (x, i) => { if (x >= best) { best = x; at = i; } });
  return w.size - 1 - at;
}
export function windowArgMinAgo(w: Window): number {
  if (!windowReady(w)) return NaN;
  let best = Infinity, at = 0;
  windowEach(w, (x, i) => { if (x <= best) { best = x; at = i; } });
  return w.size - 1 - at;
}

/** Mean absolute deviation around the mean (used by CCI, like Pine's ta.dev). */
export function windowMeanDev(w: Window): number {
  const mean = windowMean(w);
  if (!isNum(mean)) return NaN;
  let s = 0;
  windowEach(w, (x) => (s += Math.abs(x - mean)));
  return s / w.size;
}

/**
 * Least-squares line through the window (x = 0..len-1, oldest to newest).
 * Returns the fitted value at the newest bar, the slope per bar and the standard error.
 */
export function windowRegression(w: Window): { value: number; slope: number; stdErr: number } {
  if (!windowReady(w)) return { value: NaN, slope: NaN, stdErr: NaN };
  const n = w.size;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  windowEach(w, (y, x) => { sx += x; sy += y; sxx += x * x; sxy += x * y; });
  const den = n * sxx - sx * sx;
  const slope = den === 0 ? 0 : (n * sxy - sx * sy) / den;
  const intercept = (sy - slope * sx) / n;
  let ss = 0;
  windowEach(w, (y, x) => { const r = y - (intercept + slope * x); ss += r * r; });
  return { value: intercept + slope * (n - 1), slope, stdErr: n > 2 ? Math.sqrt(ss / (n - 2)) : NaN };
}

/* ------------------------------------------------------------------------------------------------
 * Moving averages
 * --------------------------------------------------------------------------------------------- */

/**
 * Exponential moving average, seeded with the SMA of the first `len` values (Pine ta.ema, TA-Lib).
 * NaN inputs are skipped: they produce NaN for that bar and don't disturb the average.
 * `alpha` lets RMA (Wilder) reuse this with alpha = 1/len.
 */
export interface Ema { len: number; alpha: number; value: number; seedSum: number; seedCount: number }
export const emaNew = (len: number, alpha = 2 / (Math.max(1, len) + 1)): Ema => ({ len: Math.max(1, len), alpha, value: NaN, seedSum: 0, seedCount: 0 });
export function emaNext(s: Ema, v: number): number {
  if (!isNum(v)) return NaN;
  if (s.seedCount < s.len) {
    s.seedSum += v;
    s.seedCount++;
    if (s.seedCount === s.len) s.value = s.seedSum / s.len;
    return s.seedCount === s.len ? s.value : NaN;
  }
  s.value = s.alpha * v + (1 - s.alpha) * s.value;
  return s.value;
}
/** Wilder's smoothing / SMMA (Pine ta.rma): an EMA with alpha = 1/len. */
export const rmaNew = (len: number): Ema => emaNew(len, 1 / Math.max(1, len));
export const rmaNext = emaNext;

/** Linearly weighted MA (Pine ta.wma): newest value has weight len. */
export interface Wma { w: Window }
export const wmaNew = (len: number): Wma => ({ w: windowNew(len) });
export function wmaNext(s: Wma, v: number): number {
  windowPush(s.w, v);
  if (!windowReady(s.w)) return NaN;
  let num = 0, den = 0;
  windowEach(s.w, (x, i) => { num += x * (i + 1); den += i + 1; });
  return num / den;
}

/** Volume-weighted MA: sma(price*volume) / sma(volume). */
export interface Vwma { pv: Sma; v: Sma }
export const vwmaNew = (len: number): Vwma => ({ pv: smaNew(len), v: smaNew(len) });
export function vwmaNext(s: Vwma, price: number, volume: number): number {
  return safeDiv(smaNext(s.pv, price * volume), smaNext(s.v, volume));
}

/** Hull MA: wma(2*wma(x, n/2) - wma(x, n), sqrt(n)). */
export interface Hma { half: Wma; full: Wma; out: Wma }
export const hmaNew = (len: number): Hma => ({ half: wmaNew(Math.max(1, Math.floor(len / 2))), full: wmaNew(len), out: wmaNew(Math.max(1, Math.floor(Math.sqrt(len)))) });
export function hmaNext(s: Hma, v: number): number {
  const diff = 2 * wmaNext(s.half, v) - wmaNext(s.full, v);
  // Feed only valid values so the outer WMA warms up once the inner ones are ready.
  return isNum(diff) ? wmaNext(s.out, diff) : NaN;
}

/** Double / triple EMA (lag-reduced). */
export interface Dema { e1: Ema; e2: Ema }
export const demaNew = (len: number): Dema => ({ e1: emaNew(len), e2: emaNew(len) });
export function demaNext(s: Dema, v: number): number {
  const a = emaNext(s.e1, v);
  const b = isNum(a) ? emaNext(s.e2, a) : NaN;
  return 2 * a - b;
}
export interface Tema { e1: Ema; e2: Ema; e3: Ema }
export const temaNew = (len: number): Tema => ({ e1: emaNew(len), e2: emaNew(len), e3: emaNew(len) });
export function temaNext(s: Tema, v: number): number {
  const a = emaNext(s.e1, v);
  const b = isNum(a) ? emaNext(s.e2, a) : NaN;
  const c = isNum(b) ? emaNext(s.e3, b) : NaN;
  return 3 * a - 3 * b + c;
}

/** Any MA type behind one interface (for "MA type" inputs). */
export type Ma =
  | { t: "sma"; s: Sma } | { t: "ema"; s: Ema } | { t: "rma"; s: Ema } | { t: "wma"; s: Wma }
  | { t: "vwma"; s: Vwma } | { t: "dema"; s: Dema } | { t: "tema"; s: Tema } | { t: "hma"; s: Hma };

export function maNew(type: MaType, len: number): Ma {
  switch (type) {
    case "sma": return { t: "sma", s: smaNew(len) };
    case "ema": return { t: "ema", s: emaNew(len) };
    case "rma": return { t: "rma", s: rmaNew(len) };
    case "wma": return { t: "wma", s: wmaNew(len) };
    case "vwma": return { t: "vwma", s: vwmaNew(len) };
    case "dema": return { t: "dema", s: demaNew(len) };
    case "tema": return { t: "tema", s: temaNew(len) };
    case "hma": return { t: "hma", s: hmaNew(len) };
  }
}
/** Feed a value (and the bar's volume, used only by VWMA). */
export function maNext(m: Ma, v: number, volume = NaN): number {
  switch (m.t) {
    case "sma": return smaNext(m.s, v);
    case "ema": case "rma": return emaNext(m.s, v);
    case "wma": return wmaNext(m.s, v);
    case "vwma": return vwmaNext(m.s, v, volume);
    case "dema": return demaNext(m.s, v);
    case "tema": return temaNext(m.s, v);
    case "hma": return hmaNext(m.s, v);
  }
}
/** Bars an MA needs before its first value (used for warm-up estimates). */
export function maWarmup(type: MaType, len: number): number {
  switch (type) {
    case "dema": return 2 * len - 1;
    case "tema": return 3 * len - 2;
    case "hma": return len + Math.floor(Math.sqrt(len)) - 1;
    default: return len;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Bar-to-bar helpers
 * --------------------------------------------------------------------------------------------- */

/** Remembers the previous bar's OHLC so indicators can use high[1], close[1]... */
export interface Prev { open: number; high: number; low: number; close: number; volume: number }
export const prevNew = (): Prev => ({ open: NaN, high: NaN, low: NaN, close: NaN, volume: NaN });
export function prevSet(p: Prev, bar: Bar): void {
  p.open = bar.open; p.high = bar.high; p.low = bar.low; p.close = bar.close; p.volume = bar.volume;
}

/**
 * True range. On the very first bar (no previous close) it is high - low, like Pine's ta.tr(true)
 * used by ta.atr.
 */
export function trueRange(bar: Bar, prevClose: number): number {
  if (!isNum(prevClose)) return bar.high - bar.low;
  return Math.max(bar.high - bar.low, Math.abs(bar.high - prevClose), Math.abs(bar.low - prevClose));
}
