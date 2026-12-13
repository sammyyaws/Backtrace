import {
  isNum, maNew, maNext, maWarmup, prevNew, prevSet, rmaNew, rmaNext,
  safeDiv, sourceOf, sumNew, sumNext, trueRange, windowArgMaxAgo, windowArgMinAgo, windowMax, windowMin, windowNew,
  windowPush, windowRegression,
  type Ema, type Ma, type Prev, type Sum, type Window,
} from "../core/primitives";
import type { IndicatorDefinition, MaType } from "../core/types";
import { C, defineIndicator, int, length, ma, maType, mult, numP, offset, offsetOf, source, src } from "./common";

/**
 * Trend indicators (Indicator Engine SRS §2.1).
 * Formulas follow TradingView's built-in scripts; each block says which one.
 */

/* ------------------------------------------------------------------------------------------------
 * Moving averages: one definition per method, all with Length / Source / Offset (SRS §5.1)
 * --------------------------------------------------------------------------------------------- */

function movingAverage(id: MaType, name: string, shortName: string, description: string, color: string, keywords: string[] = []): IndicatorDefinition<{ m: Ma }> {
  const def = 20;
  return defineIndicator({
    id,
    name,
    shortName,
    category: "trend",
    keywords: ["moving average", "ma", ...keywords],
    description,
    placement: { default: "overlay", allowed: ["overlay", "pane"] },
    scaleGroup: "price",
    params: [length(def), source(), offset()],
    outputs: [{ key: "ma", label: shortName, plot: "line", color, lineWidth: 2, offset: offsetOf, format: "price" }],
    warmup: (p) => maWarmup(id, int(p, "length")),
    init: (p) => ({ m: maNew(id, int(p, "length")) }),
    next(s, bar, w, p) {
      w.set(0, maNext(s.m, sourceOf(bar, src(p)), bar.volume));
    },
  });
}

export const sma = movingAverage("sma", "Simple Moving Average", "SMA", "Average of the last N prices, each weighted equally.", C.blue);
export const ema = movingAverage("ema", "Exponential Moving Average", "EMA", "Moving average that gives more weight to recent prices.", C.orange);
export const wma = movingAverage("wma", "Weighted Moving Average", "WMA", "Moving average with linearly increasing weights on recent prices.", C.purple);
export const vwma = movingAverage("vwma", "Volume Weighted Moving Average", "VWMA", "Moving average where each price is weighted by its volume. Needs volume data.", C.teal, ["volume"]);
export const dema = movingAverage("dema", "Double Exponential Moving Average", "DEMA", "2×EMA − EMA(EMA): an EMA with less lag.", C.sky);
export const tema = movingAverage("tema", "Triple Exponential Moving Average", "TEMA", "3×EMA − 3×EMA(EMA) + EMA(EMA(EMA)): even less lag than DEMA.", C.pink);
export const hma = movingAverage("hma", "Hull Moving Average", "HMA", "WMA(2×WMA(n/2) − WMA(n), √n): smooth and responsive.", C.amber, ["hull"]);
export const rma = movingAverage("rma", "Smoothed Moving Average", "SMMA", "Wilder's smoothing (RMA): an EMA with alpha = 1/length. Used inside RSI and ATR.", C.green, ["smma", "rma", "wilder"]);

/** "Moving Average" with a selectable method (SRS §5.1 MA Type). */
export const movingAverageAny = defineIndicator<{ m: Ma }>({
  id: "ma",
  name: "Moving Average",
  shortName: "MA",
  category: "trend",
  keywords: ["moving average", "sma", "ema", "wma"],
  description: "A moving average with a choice of method: SMA, EMA, WMA, SMMA, VWMA, DEMA, TEMA or HMA.",
  placement: { default: "overlay", allowed: ["overlay", "pane"] },
  scaleGroup: "price",
  params: [length(20), source(), offset(), maType("sma")],
  outputs: [{ key: "ma", label: "MA", plot: "line", color: C.blue, lineWidth: 2, offset: offsetOf, format: "price" }],
  warmup: (p) => maWarmup(ma(p), int(p, "length")),
  init: (p) => ({ m: maNew(ma(p), int(p, "length")) }),
  next(s, bar, w, p) {
    w.set(0, maNext(s.m, sourceOf(bar, src(p)), bar.volume));
  },
});

/** Moving Average Ribbon: four MAs of one method (TradingView "Moving Average Ribbon"). */
export const maRibbon = defineIndicator<{ m: Ma[] }>({
  id: "ma-ribbon",
  name: "Moving Average Ribbon",
  shortName: "MA Ribbon",
  category: "trend",
  keywords: ["ribbon", "moving average"],
  description: "Four moving averages of different lengths; their spacing and order show trend strength.",
  placement: { default: "overlay", allowed: ["overlay"] },
  scaleGroup: "price",
  params: [maType("sma"), source(), length(20, "MA 1 length", "len1"), length(50, "MA 2 length", "len2"), length(100, "MA 3 length", "len3"), length(200, "MA 4 length", "len4")],
  outputs: [
    { key: "ma1", label: "MA 1", plot: "line", color: "#f6c309", format: "price" },
    { key: "ma2", label: "MA 2", plot: "line", color: "#fb9800", format: "price" },
    { key: "ma3", label: "MA 3", plot: "line", color: "#fb6500", format: "price" },
    { key: "ma4", label: "MA 4", plot: "line", color: "#f60c0c", format: "price" },
  ],
  warmup: (p) => maWarmup(ma(p), Math.max(int(p, "len1"), int(p, "len2"), int(p, "len3"), int(p, "len4"))),
  init: (p) => ({ m: ["len1", "len2", "len3", "len4"].map((k) => maNew(ma(p), int(p, k))) }),
  next(s, bar, w, p) {
    const v = sourceOf(bar, src(p));
    s.m.forEach((m, i) => w.set(i, maNext(m, v, bar.volume)));
  },
});

/* ------------------------------------------------------------------------------------------------
 * MACD (TradingView "MACD"; SRS §5.3)
 * --------------------------------------------------------------------------------------------- */

const MACD_MA: MaType[] = ["ema", "sma"];
export const macd = defineIndicator<{ fast: Ma; slow: Ma; signal: Ma; prevHist: number }>({
  id: "macd",
  name: "Moving Average Convergence Divergence",
  shortName: "MACD",
  category: "trend",
  alsoIn: ["momentum"],
  keywords: ["convergence", "divergence", "histogram"],
  description: "Difference between a fast and a slow moving average, with a signal line and a histogram of their gap.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "macd",
  params: [
    length(12, "Fast length", "fast"),
    length(26, "Slow length", "slow"),
    source(),
    length(9, "Signal smoothing", "signal", 200),
    maType("ema", "oscMa", "Oscillator MA type", MACD_MA),
    maType("ema", "sigMa", "Signal line MA type", MACD_MA),
  ],
  outputs: [
    {
      key: "hist", label: "Histogram", plot: "histogram", color: C.teal,
      // Index 0 grows above zero; the palette covers falling-above, rising-below and falling-below.
      palette: [
        { key: "fallAbove", label: "Falling above 0", color: C.lightGreen },
        { key: "riseBelow", label: "Rising below 0", color: C.lightRed },
        { key: "fallBelow", label: "Falling below 0", color: "#ff5252" },
      ],
    },
    { key: "macd", label: "MACD", plot: "line", color: C.blue },
    { key: "signal", label: "Signal", plot: "line", color: C.orange },
  ],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => maWarmup(p.oscMa as MaType, Math.max(int(p, "fast"), int(p, "slow"))) + int(p, "signal") - 1,
  init: (p) => ({
    fast: maNew(p.oscMa as MaType, int(p, "fast")),
    slow: maNew(p.oscMa as MaType, int(p, "slow")),
    signal: maNew(p.sigMa as MaType, int(p, "signal")),
    prevHist: NaN,
  }),
  next(s, bar, w, p) {
    const v = sourceOf(bar, src(p));
    const line = maNext(s.fast, v) - maNext(s.slow, v);
    const sig = isNum(line) ? maNext(s.signal, line) : NaN;
    const hist = line - sig;
    w.set(0, hist);
    w.set(1, line);
    w.set(2, sig);
    if (isNum(hist)) {
      const rising = !isNum(s.prevHist) || hist > s.prevHist;
      w.color(0, hist >= 0 ? (rising ? 0 : 1) : rising ? 2 : 3);
      s.prevHist = hist;
    }
  },
});

/* ------------------------------------------------------------------------------------------------
 * Parabolic SAR (TradingView built-in "Parabolic SAR" algorithm)
 * --------------------------------------------------------------------------------------------- */

interface SarState { n: number; result: number; maxMin: number; acc: number; isBelow: boolean; h1: number; h2: number; l1: number; l2: number; c1: number }
export const parabolicSar = defineIndicator<SarState>({
  id: "psar",
  name: "Parabolic SAR",
  shortName: "SAR",
  category: "trend",
  keywords: ["stop and reverse", "sar", "parabolic"],
  description: "Trailing stop dots that follow the trend and flip side when price crosses them.",
  placement: { default: "overlay", allowed: ["overlay"] },
  scaleGroup: "price",
  params: [
    { key: "start", label: "Start", type: "number", default: 0.02, min: 0.001, max: 1, step: 0.01 },
    { key: "inc", label: "Increment", type: "number", default: 0.02, min: 0.001, max: 1, step: 0.01 },
    { key: "max", label: "Maximum", type: "number", default: 0.2, min: 0.001, max: 1, step: 0.01 },
  ],
  outputs: [{ key: "sar", label: "SAR", plot: "circles", color: C.teal, palette: [{ key: "down", label: "Above price", color: C.red }], format: "price" }],
  warmup: () => 2,
  init: () => ({ n: 0, result: NaN, maxMin: NaN, acc: NaN, isBelow: false, h1: NaN, h2: NaN, l1: NaN, l2: NaN, c1: NaN }),
  next(s, bar, w, p) {
    const start = numP(p, "start"), inc = numP(p, "inc"), max = numP(p, "max");
    const { high, low, close } = bar;
    if (!isNum(high) || !isNum(low) || !isNum(close)) return; // skip bad bars, keep state
    let first = false;
    if (s.n === 1) {
      // Second bar: decide the initial direction from the first two closes.
      if (close > s.c1) { s.isBelow = true; s.maxMin = high; s.result = s.l1; }
      else { s.isBelow = false; s.maxMin = low; s.result = s.h1; }
      first = true;
      s.acc = start;
    }
    if (s.n >= 1) {
      // 1. This bar's SAR, moved toward the extreme point by the acceleration factor...
      s.result = s.result + s.acc * (s.maxMin - s.result);
      // 2. ...but never inside the previous two bars' range (Wilder's rule, applied BEFORE the
      //    reversal test, as in Wilder's book and TA-Lib).
      if (s.isBelow) { s.result = Math.min(s.result, s.l1); if (s.n > 1) s.result = Math.min(s.result, s.l2); }
      else { s.result = Math.max(s.result, s.h1); if (s.n > 1) s.result = Math.max(s.result, s.h2); }
      // 3. Price crossed the SAR: reverse. The new SAR starts at the old extreme point.
      if (s.isBelow && low < s.result) {
        first = true; s.isBelow = false; s.result = Math.max(s.maxMin, high, s.h1); s.maxMin = low; s.acc = start;
      } else if (!s.isBelow && high > s.result) {
        first = true; s.isBelow = true; s.result = Math.min(s.maxMin, low, s.l1); s.maxMin = high; s.acc = start;
      }
      // 4. A new extreme in the trend's direction speeds the SAR up.
      if (!first) {
        if (s.isBelow) { if (high > s.maxMin) { s.maxMin = high; s.acc = Math.min(s.acc + inc, max); } }
        else if (low < s.maxMin) { s.maxMin = low; s.acc = Math.min(s.acc + inc, max); }
      }
      w.set(0, s.result);
      w.color(0, s.isBelow ? 0 : 1);
    }
    s.h2 = s.h1; s.l2 = s.l1; s.h1 = high; s.l1 = low; s.c1 = close;
    s.n++;
  },
});

/* ------------------------------------------------------------------------------------------------
 * Supertrend (TradingView built-in "Supertrend")
 * --------------------------------------------------------------------------------------------- */

interface StState { atr: Ema; prevClose: number; lower: number; upper: number; st: number; dir: number; atrReady: boolean }
export const supertrend = defineIndicator<StState>({
  id: "supertrend",
  name: "Supertrend",
  shortName: "Supertrend",
  category: "trend",
  keywords: ["atr", "trailing", "trend"],
  description: "An ATR-based trailing line: below price in an uptrend, above price in a downtrend.",
  placement: { default: "overlay", allowed: ["overlay"] },
  scaleGroup: "price",
  params: [length(10, "ATR length", "atrLength"), mult(3, "Factor", "factor")],
  outputs: [
    { key: "up", label: "Up trend", plot: "line", color: C.green, lineWidth: 2, format: "price" },
    { key: "down", label: "Down trend", plot: "line", color: C.red, lineWidth: 2, format: "price" },
    // The candle body middle, only used as the other side of the fills. Hidden by default.
    { key: "body", label: "Body middle", plot: "line", color: C.grey, hidden: true, format: "price" },
  ],
  fills: [
    { key: "upFill", label: "Up trend fill", upper: "body", lower: "up", color: C.green, opacity: 0.1 },
    { key: "downFill", label: "Down trend fill", upper: "down", lower: "body", color: C.red, opacity: 0.1 },
  ],
  warmup: (p) => int(p, "atrLength") + 1,
  init: (p) => ({ atr: rmaNew(int(p, "atrLength")), prevClose: NaN, lower: NaN, upper: NaN, st: NaN, dir: 1, atrReady: false }),
  next(s, bar, w, p) {
    const atr = rmaNext(s.atr, trueRange(bar, s.prevClose));
    const f = numP(p, "factor");
    const hl2 = (bar.high + bar.low) / 2;
    if (isNum(atr)) {
      let upper = hl2 + f * atr;
      let lower = hl2 - f * atr;
      const prevLower = isNum(s.lower) ? s.lower : 0;
      const prevUpper = isNum(s.upper) ? s.upper : 0;
      // Bands only tighten while price stays on their side.
      lower = lower > prevLower || s.prevClose < prevLower ? lower : prevLower;
      upper = upper < prevUpper || s.prevClose > prevUpper ? upper : prevUpper;
      let dir: number;
      if (!s.atrReady) dir = 1;
      else if (s.st === prevUpper) dir = bar.close > upper ? -1 : 1;
      else dir = bar.close < lower ? 1 : -1;
      s.st = dir === -1 ? lower : upper;
      s.lower = lower;
      s.upper = upper;
      s.dir = dir;
      s.atrReady = true;
      // dir -1 = uptrend (line under price).
      w.set(dir === -1 ? 0 : 1, s.st);
      w.set(2, (bar.open + bar.close) / 2);
    }
    s.prevClose = bar.close;
  },
});

/* ------------------------------------------------------------------------------------------------
 * Ichimoku Cloud (TradingView built-in "Ichimoku Cloud")
 * --------------------------------------------------------------------------------------------- */

interface IchiState { convH: Window; convL: Window; baseH: Window; baseL: Window; spanH: Window; spanL: Window }
const donchianMid = (h: Window, l: Window) => (windowMax(h) + windowMin(l)) / 2;
export const ichimoku = defineIndicator<IchiState>({
  id: "ichimoku",
  name: "Ichimoku Cloud",
  shortName: "Ichimoku",
  category: "trend",
  keywords: ["ichimoku", "kumo", "cloud", "tenkan", "kijun"],
  description: "Conversion and base lines, a cloud plotted ahead of price, and a lagging span plotted behind it. The lagging span shows each close at an earlier bar, so past bars display later prices.",
  placement: { default: "overlay", allowed: ["overlay"] },
  scaleGroup: "price",
  params: [
    length(9, "Conversion line length", "conv", 500),
    length(26, "Base line length", "base", 500),
    length(52, "Leading span B length", "spanB", 500),
    length(26, "Displacement", "disp", 500),
  ],
  outputs: [
    { key: "conv", label: "Conversion line", plot: "line", color: C.sky, format: "price" },
    { key: "base", label: "Base line", plot: "line", color: "#801922", format: "price" },
    { key: "lag", label: "Lagging span", plot: "line", color: "#43a047", offset: (p) => -(int(p, "disp") - 1), displacedIntoPast: true, format: "price" },
    { key: "spanA", label: "Leading span A", plot: "line", color: "#a5d6a7", offset: (p) => int(p, "disp") - 1, format: "price" },
    { key: "spanB", label: "Leading span B", plot: "line", color: "#ef9a9a", offset: (p) => int(p, "disp") - 1, format: "price" },
  ],
  fills: [{ key: "cloud", label: "Cloud", upper: "spanA", lower: "spanB", color: "#43a047", colorBelow: "#f44336", opacity: 0.12 }],
  warmup: (p) => Math.max(int(p, "spanB"), int(p, "base")),
  init: (p) => ({
    convH: windowNew(int(p, "conv")), convL: windowNew(int(p, "conv")),
    baseH: windowNew(int(p, "base")), baseL: windowNew(int(p, "base")),
    spanH: windowNew(int(p, "spanB")), spanL: windowNew(int(p, "spanB")),
  }),
  next(s, bar, w) {
    windowPush(s.convH, bar.high); windowPush(s.convL, bar.low);
    windowPush(s.baseH, bar.high); windowPush(s.baseL, bar.low);
    windowPush(s.spanH, bar.high); windowPush(s.spanL, bar.low);
    const conv = donchianMid(s.convH, s.convL);
    const base = donchianMid(s.baseH, s.baseL);
    w.set(0, conv);
    w.set(1, base);
    w.set(2, bar.close); // drawn displaced into the past by the output offset
    w.set(3, (conv + base) / 2);
    w.set(4, donchianMid(s.spanH, s.spanL));
  },
});

/* ------------------------------------------------------------------------------------------------
 * Directional movement: DMI, ADX (TradingView "DMI" / "ADX")
 * --------------------------------------------------------------------------------------------- */

interface DmiState { prev: Prev; tr: Ema; plus: Ema; minus: Ema; adx: Ema }
function dmiStep(s: DmiState, bar: Parameters<IndicatorDefinition["next"]>[1]): { plus: number; minus: number; adx: number } {
  const up = bar.high - s.prev.high;
  const down = s.prev.low - bar.low;
  const hasPrev = isNum(s.prev.close);
  const plusDM = !hasPrev ? NaN : up > down && up > 0 ? up : 0;
  const minusDM = !hasPrev ? NaN : down > up && down > 0 ? down : 0;
  const tr = hasPrev ? trueRange(bar, s.prev.close) : NaN;
  const trur = rmaNext(s.tr, tr);
  const plus = 100 * safeDiv(rmaNext(s.plus, plusDM), trur);
  const minus = 100 * safeDiv(rmaNext(s.minus, minusDM), trur);
  const sum = plus + minus;
  const adx = isNum(sum) ? 100 * rmaNext(s.adx, Math.abs(plus - minus) / (sum === 0 ? 1 : sum)) : NaN;
  prevSet(s.prev, bar);
  return { plus, minus, adx };
}
const dmiInit = (p: Record<string, unknown>): DmiState => ({
  prev: prevNew(),
  tr: rmaNew(Number(p.length)),
  plus: rmaNew(Number(p.length)),
  minus: rmaNew(Number(p.length)),
  adx: rmaNew(Number(p.adxSmoothing)),
});

export const adx = defineIndicator<DmiState>({
  id: "adx",
  name: "Average Directional Index",
  shortName: "ADX",
  category: "trend",
  keywords: ["directional", "trend strength"],
  description: "Trend strength from 0 to 100, regardless of direction. Above ~25 is usually called trending.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "0-100",
  params: [length(14, "DI length"), length(14, "ADX smoothing", "adxSmoothing", 500)],
  outputs: [{ key: "adx", label: "ADX", plot: "line", color: C.red }],
  levels: [{ key: "trend", label: "Trend threshold", value: () => 25, color: C.grey }],
  warmup: (p) => int(p, "length") + int(p, "adxSmoothing"),
  init: dmiInit,
  next(s, bar, w) {
    w.set(0, dmiStep(s, bar).adx);
  },
});

export const dmi = defineIndicator<DmiState>({
  id: "dmi",
  name: "Directional Movement Index",
  shortName: "DMI",
  category: "trend",
  keywords: ["+di", "-di", "directional", "adx"],
  description: "+DI and −DI show which direction is stronger; ADX shows how strong the trend is.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "0-100",
  params: [length(14, "DI length"), length(14, "ADX smoothing", "adxSmoothing", 500)],
  outputs: [
    { key: "adx", label: "ADX", plot: "line", color: C.red },
    { key: "plus", label: "+DI", plot: "line", color: C.blue },
    { key: "minus", label: "−DI", plot: "line", color: C.orange },
  ],
  warmup: (p) => int(p, "length") + int(p, "adxSmoothing"),
  init: dmiInit,
  next(s, bar, w) {
    const r = dmiStep(s, bar);
    w.set(0, r.adx);
    w.set(1, r.plus);
    w.set(2, r.minus);
  },
});

/* ------------------------------------------------------------------------------------------------
 * Aroon, Vortex
 * --------------------------------------------------------------------------------------------- */

export const aroon = defineIndicator<{ h: Window; l: Window }>({
  id: "aroon",
  name: "Aroon",
  shortName: "Aroon",
  category: "trend",
  keywords: ["aroon up", "aroon down"],
  description: "How recently the highest high (Up) and lowest low (Down) happened within the length, as 0–100.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "0-100",
  params: [length(14)],
  outputs: [
    { key: "up", label: "Aroon Up", plot: "line", color: C.orange },
    { key: "down", label: "Aroon Down", plot: "line", color: C.blue },
  ],
  warmup: (p) => int(p, "length") + 1,
  // Window of length+1 bars, like Pine's ta.highestbars(high, length + 1).
  init: (p) => ({ h: windowNew(int(p, "length") + 1), l: windowNew(int(p, "length") + 1) }),
  next(s, bar, w, p) {
    const n = int(p, "length");
    windowPush(s.h, bar.high);
    windowPush(s.l, bar.low);
    w.set(0, (100 * (n - windowArgMaxAgo(s.h))) / n);
    w.set(1, (100 * (n - windowArgMinAgo(s.l))) / n);
  },
});

export const vortex = defineIndicator<{ prev: Prev; vmp: Sum; vmm: Sum; tr: Sum }>({
  id: "vortex",
  name: "Vortex Indicator",
  shortName: "VI",
  category: "trend",
  keywords: ["vortex", "vi+", "vi-"],
  description: "VI+ and VI− compare upward and downward price movement; crossings can mark trend changes.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "vortex",
  params: [length(14)],
  outputs: [
    { key: "plus", label: "VI +", plot: "line", color: C.blue },
    { key: "minus", label: "VI −", plot: "line", color: C.red },
  ],
  warmup: (p) => int(p, "length") + 1,
  init: (p) => ({ prev: prevNew(), vmp: sumNew(int(p, "length")), vmm: sumNew(int(p, "length")), tr: sumNew(int(p, "length")) }),
  next(s, bar, w) {
    const hasPrev = isNum(s.prev.close);
    const vmp = sumNext(s.vmp, hasPrev ? Math.abs(bar.high - s.prev.low) : NaN);
    const vmm = sumNext(s.vmm, hasPrev ? Math.abs(bar.low - s.prev.high) : NaN);
    const tr = sumNext(s.tr, hasPrev ? trueRange(bar, s.prev.close) : NaN);
    w.set(0, safeDiv(vmp, tr));
    w.set(1, safeDiv(vmm, tr));
    prevSet(s.prev, bar);
  },
});

/* ------------------------------------------------------------------------------------------------
 * Linear Regression (curve). Also listed under Statistical.
 * --------------------------------------------------------------------------------------------- */

export const linearRegression = defineIndicator<{ w: Window }>({
  id: "linreg",
  name: "Linear Regression",
  shortName: "LinReg",
  category: "trend",
  alsoIn: ["statistical"],
  keywords: ["regression", "least squares", "lsma"],
  description: "End point of the least-squares line fitted to the last N prices, drawn bar by bar (Pine ta.linreg).",
  placement: { default: "overlay", allowed: ["overlay", "pane"] },
  scaleGroup: "price",
  params: [length(25), source(), offset()],
  outputs: [{ key: "lr", label: "Linear regression", plot: "line", color: C.blue, lineWidth: 2, offset: offsetOf, format: "price" }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ w: windowNew(int(p, "length")) }),
  next(s, bar, w, p) {
    windowPush(s.w, sourceOf(bar, src(p)));
    w.set(0, windowRegression(s.w).value);
  },
});

export const TREND: IndicatorDefinition[] = [
  sma, ema, wma, vwma, dema, tema, hma, rma, movingAverageAny, maRibbon,
  macd, parabolicSar, supertrend, ichimoku, adx, dmi, aroon, vortex, linearRegression,
] as IndicatorDefinition[];
