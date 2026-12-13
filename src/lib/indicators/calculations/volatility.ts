import {
  emaNew, emaNext, historyAgo, historyNew, historyPush, isNum, maNew, maNext, maWarmup, rmaNew, rmaNext, safeDiv, sourceOf,
  stdevNew, stdevNext, trueRange, windowMax, windowMin, windowNew, windowPush,
  type Ema, type Ma, type Stdev, type Window,
} from "../core/primitives";
import type { IndicatorDefinition, MaType } from "../core/types";
import { C, defineIndicator, int, length, ma, maType, mult, numP, offset, offsetOf, source, src } from "./common";

/**
 * Volatility indicators (Indicator Engine SRS §2.3). Formulas follow TradingView's built-ins.
 */

/* ------------------------------------------------------------------------------------------------
 * Bollinger Bands (SRS §5.4) and Bollinger Band Width
 * --------------------------------------------------------------------------------------------- */

interface BbState { basis: Ma; sd: Stdev }
function bbStep(s: BbState, v: number, k: number): { basis: number; upper: number; lower: number } {
  const basis = maNext(s.basis, v);
  const dev = k * stdevNext(s.sd, v);
  return { basis, upper: basis + dev, lower: basis - dev };
}

export const bollingerBands = defineIndicator<BbState>({
  id: "bb",
  name: "Bollinger Bands",
  shortName: "BB",
  category: "volatility",
  keywords: ["bollinger", "bands", "standard deviation"],
  description: "A moving average with bands a number of standard deviations above and below it. Bands widen when volatility rises.",
  placement: { default: "overlay", allowed: ["overlay", "pane"] },
  scaleGroup: "price",
  params: [length(20), source(), mult(2, "StdDev"), offset(), maType("sma", "maType", "Basis MA type", ["sma", "ema", "wma", "rma", "vwma"])],
  outputs: [
    { key: "upper", label: "Upper", plot: "line", color: C.blue, offset: offsetOf, format: "price" },
    { key: "basis", label: "Basis", plot: "line", color: C.orange, offset: offsetOf, format: "price" },
    { key: "lower", label: "Lower", plot: "line", color: C.blue, offset: offsetOf, format: "price" },
  ],
  fills: [{ key: "fill", label: "Background", upper: "upper", lower: "lower", color: C.blue, opacity: 0.08 }],
  warmup: (p) => maWarmup(ma(p), int(p, "length")),
  init: (p) => ({ basis: maNew(ma(p), int(p, "length")), sd: stdevNew(int(p, "length")) }),
  next(s, bar, w, p) {
    const r = bbStep(s, sourceOf(bar, src(p)), numP(p, "mult"));
    w.set(0, r.upper);
    w.set(1, r.basis);
    w.set(2, r.lower);
  },
});

export const bollingerBandWidth = defineIndicator<BbState>({
  id: "bbw",
  name: "Bollinger Band Width",
  shortName: "BBW",
  category: "volatility",
  keywords: ["bollinger", "width", "squeeze"],
  description: "(Upper − Lower) / Basis of the Bollinger Bands. Low values mark a volatility squeeze.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "bbw",
  params: [length(20), source(), mult(2, "StdDev")],
  outputs: [{ key: "bbw", label: "BBW", plot: "line", color: C.sky }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ basis: maNew("sma", int(p, "length")), sd: stdevNew(int(p, "length")) }),
  next(s, bar, w, p) {
    const r = bbStep(s, sourceOf(bar, src(p)), numP(p, "mult"));
    w.set(0, safeDiv(r.upper - r.lower, r.basis));
  },
});

/* ------------------------------------------------------------------------------------------------
 * ATR (SRS §5.5), Average Range
 * --------------------------------------------------------------------------------------------- */

export const atr = defineIndicator<{ prevClose: number; m: Ma }>({
  id: "atr",
  name: "Average True Range",
  shortName: "ATR",
  category: "volatility",
  keywords: ["true range", "wilder", "volatility"],
  description: "Average of the true range (the bar's range including any gap from the previous close).",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "atr",
  params: [length(14), maType("rma", "smoothing", "Smoothing", ["rma", "sma", "ema", "wma"])],
  outputs: [{ key: "atr", label: "ATR", plot: "line", color: "#b71c1c", format: "price" }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ prevClose: NaN, m: maNew(p.smoothing as MaType, int(p, "length")) }),
  next(s, bar, w) {
    w.set(0, maNext(s.m, trueRange(bar, s.prevClose)));
    s.prevClose = bar.close;
  },
});

export const averageRange = defineIndicator<{ m: Ma }>({
  id: "avg-range",
  name: "Average Range",
  shortName: "Avg Range",
  category: "volatility",
  keywords: ["adr", "average daily range", "range"],
  description: "Simple average of each bar's high − low (on a daily chart this is the Average Daily Range).",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "atr",
  params: [length(14)],
  outputs: [{ key: "range", label: "Average range", plot: "line", color: C.amber, format: "price" }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ m: maNew("sma", int(p, "length")) }),
  next(s, bar, w) {
    w.set(0, maNext(s.m, bar.high - bar.low));
  },
});

/* ------------------------------------------------------------------------------------------------
 * Keltner Channels, Donchian Channels
 * --------------------------------------------------------------------------------------------- */

interface KcState { basis: Ma; range: Ma | Ema; prevClose: number }
export const keltnerChannels = defineIndicator<KcState>({
  id: "kc",
  name: "Keltner Channels",
  shortName: "KC",
  category: "volatility",
  keywords: ["keltner", "channel", "envelope"],
  description: "A moving average with bands set a multiple of the average range away from it.",
  placement: { default: "overlay", allowed: ["overlay"] },
  scaleGroup: "price",
  params: [
    length(20),
    mult(2),
    source(),
    { key: "useEma", label: "Use exponential MA", type: "bool", default: true, inLabel: false },
    {
      key: "bands", label: "Bands style", type: "select", default: "atr", inLabel: false,
      options: [{ value: "atr", label: "Average True Range" }, { value: "tr", label: "True Range" }, { value: "range", label: "Range" }],
    },
    length(10, "ATR length", "atrLength", 500),
  ],
  outputs: [
    { key: "upper", label: "Upper", plot: "line", color: C.blue, format: "price" },
    { key: "basis", label: "Basis", plot: "line", color: C.blue, format: "price" },
    { key: "lower", label: "Lower", plot: "line", color: C.blue, format: "price" },
  ],
  fills: [{ key: "fill", label: "Background", upper: "upper", lower: "lower", color: C.blue, opacity: 0.08 }],
  warmup: (p) => Math.max(int(p, "length"), int(p, "atrLength")),
  init: (p) => ({
    basis: maNew(p.useEma ? "ema" : "sma", int(p, "length")),
    // "range" smooths (high - low) with RMA over the main length, as TradingView does.
    range: p.bands === "atr" ? rmaNew(int(p, "atrLength")) : rmaNew(int(p, "length")),
    prevClose: NaN,
  }),
  next(s, bar, w, p) {
    const basis = maNext(s.basis, sourceOf(bar, src(p)));
    const tr = trueRange(bar, s.prevClose);
    s.prevClose = bar.close;
    const r = p.bands === "tr" ? tr : p.bands === "atr" ? rmaNext(s.range as Ema, tr) : rmaNext(s.range as Ema, bar.high - bar.low);
    const k = numP(p, "mult");
    w.set(0, basis + k * r);
    w.set(1, basis);
    w.set(2, basis - k * r);
  },
});

export const donchianChannels = defineIndicator<{ h: Window; l: Window }>({
  id: "dc",
  name: "Donchian Channels",
  shortName: "DC",
  category: "volatility",
  keywords: ["donchian", "channel", "breakout", "turtle"],
  description: "Highest high and lowest low of the last N bars (including the current bar), and their midpoint.",
  placement: { default: "overlay", allowed: ["overlay"] },
  scaleGroup: "price",
  params: [length(20), offset()],
  outputs: [
    { key: "upper", label: "Upper", plot: "line", color: C.blue, offset: offsetOf, format: "price" },
    { key: "basis", label: "Basis", plot: "line", color: C.orange, offset: offsetOf, format: "price" },
    { key: "lower", label: "Lower", plot: "line", color: C.blue, offset: offsetOf, format: "price" },
  ],
  fills: [{ key: "fill", label: "Background", upper: "upper", lower: "lower", color: C.blue, opacity: 0.08 }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ h: windowNew(int(p, "length")), l: windowNew(int(p, "length")) }),
  next(s, bar, w) {
    windowPush(s.h, bar.high);
    windowPush(s.l, bar.low);
    const hi = windowMax(s.h), lo = windowMin(s.l);
    w.set(0, hi);
    w.set(1, (hi + lo) / 2);
    w.set(2, lo);
  },
});

/* ------------------------------------------------------------------------------------------------
 * Standard Deviation, Historical Volatility, Chaikin Volatility
 * --------------------------------------------------------------------------------------------- */

export const standardDeviation = defineIndicator<{ sd: Stdev }>({
  id: "stdev",
  name: "Standard Deviation",
  shortName: "StdDev",
  category: "volatility",
  alsoIn: ["statistical"],
  keywords: ["standard deviation", "sigma"],
  description: "Population standard deviation of the source over the last N bars.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "stdev",
  params: [length(20), source()],
  outputs: [{ key: "sd", label: "StdDev", plot: "line", color: C.sky, format: "price" }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ sd: stdevNew(int(p, "length")) }),
  next(s, bar, w, p) {
    w.set(0, stdevNext(s.sd, sourceOf(bar, src(p))));
  },
});

export const historicalVolatility = defineIndicator<{ prev: number; sd: Stdev }>({
  id: "hv",
  name: "Historical Volatility",
  shortName: "HV",
  category: "volatility",
  keywords: ["historical volatility", "annualised", "annualized"],
  description: "Annualised standard deviation of log returns, in percent. Bars per year are worked out from the chart timeframe and the trading days per year.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "hv",
  params: [length(10), { key: "annual", label: "Trading days per year", type: "int", default: 365, min: 1, max: 366, inLabel: false, help: "365 for crypto, about 252 for stocks." }],
  outputs: [{ key: "hv", label: "HV", plot: "line", color: C.sky, format: "percent" }],
  warmup: (p) => int(p, "length") + 1,
  init: (p) => ({ prev: NaN, sd: stdevNew(int(p, "length")) }),
  next(s, bar, w, p, ctx) {
    const r = Math.log(safeDiv(bar.close, s.prev));
    if (isNum(bar.close)) s.prev = bar.close;
    if (!isNum(r)) return;
    // Bars per year: intraday and daily bars scale from trading days; weekly/monthly use calendar time.
    const day = 86400;
    const barsPerYear = ctx.intervalSec <= day ? (numP(p, "annual") * day) / ctx.intervalSec : (365 * day) / ctx.intervalSec;
    w.set(0, 100 * stdevNext(s.sd, r) * Math.sqrt(barsPerYear));
  },
});

export const chaikinVolatility = defineIndicator<{ e: Ema; h: Window }>({
  id: "chaikin-vol",
  name: "Chaikin Volatility",
  shortName: "Chaikin Vol",
  category: "volatility",
  keywords: ["chaikin", "volatility"],
  description: "Percent change of the EMA of the high–low range over a number of bars.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "chaikin-vol",
  params: [length(10, "EMA length"), length(10, "ROC length", "rocLength", 500)],
  outputs: [{ key: "cv", label: "Chaikin volatility", plot: "line", color: C.sky, format: "percent" }],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => int(p, "length") + int(p, "rocLength"),
  init: (p) => ({ e: emaNew(int(p, "length")), h: historyNew(int(p, "rocLength")) }),
  next(s, bar, w, p) {
    const e = emaNext(s.e, bar.high - bar.low);
    if (!isNum(e)) return;
    historyPush(s.h, e);
    const old = historyAgo(s.h, int(p, "rocLength"));
    w.set(0, 100 * safeDiv(e - old, old));
  },
});

export const VOLATILITY: IndicatorDefinition[] = [
  bollingerBands, atr, keltnerChannels, donchianChannels, standardDeviation, historicalVolatility, chaikinVolatility, averageRange, bollingerBandWidth,
] as IndicatorDefinition[];
