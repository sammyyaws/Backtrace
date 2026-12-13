import {
  emaNew, emaNext, historyAgo, historyNew, historyPush, isNum, maNew, maNext, safeDiv, smaNew, smaNext, sourceOf, sumNew, sumNext,
  type Ema, type Ma, type Sma, type Sum, type Window,
} from "../core/primitives";
import { periodId, type PeriodUnit } from "../core/periods";
import type { IndicatorDefinition, MaType, SelectParam } from "../core/types";
import { C, defineIndicator, int, length, mult, numP, source, src } from "./common";

/**
 * Volume indicators (Indicator Engine SRS §2.4). All of them need volume data: when a provider has
 * none, volume is NaN and these indicators show gaps instead of made-up values.
 */

/* ------------------------------------------------------------------------------------------------
 * Volume (SRS §5.6)
 * --------------------------------------------------------------------------------------------- */

const VOLUME_SMOOTHING: SelectParam = {
  key: "smoothing",
  label: "Smoothing",
  type: "select",
  default: "none",
  options: [{ value: "none", label: "Disabled" }, { value: "sma", label: "SMA" }, { value: "ema", label: "EMA" }],
  inLabel: false,
};

export const volume = defineIndicator<{ ma: Ma | null }>({
  id: "volume",
  name: "Volume",
  shortName: "Vol",
  category: "volume",
  keywords: ["volume", "vol"],
  description: "Traded volume per bar, coloured by whether the bar closed up or down, with an optional moving average.",
  // Allowed on the main chart too: it then sits along the bottom on its own scale.
  placement: { default: "pane", allowed: ["pane", "overlay"] },
  scaleGroup: "volume",
  params: [VOLUME_SMOOTHING, { ...length(20, "Smoothing length", "maLength", 500), inLabel: false }],
  outputs: [
    { key: "vol", label: "Volume", plot: "histogram", color: C.teal, opacity: 0.5, palette: [{ key: "down", label: "Down colour", color: "#ef5350" }], format: "volume" },
    { key: "ma", label: "Volume MA", plot: "line", color: C.blue, format: "volume" },
  ],
  warmup: () => 1,
  init: (p) => ({ ma: p.smoothing === "none" ? null : maNew(p.smoothing as MaType, int(p, "maLength")) }),
  next(s, bar, w) {
    w.set(0, bar.volume);
    w.color(0, bar.close >= bar.open ? 0 : 1);
    if (s.ma) w.set(1, maNext(s.ma, bar.volume));
  },
});

/* ------------------------------------------------------------------------------------------------
 * Cumulative: OBV, Accumulation/Distribution
 * --------------------------------------------------------------------------------------------- */

export const obv = defineIndicator<{ prevClose: number; total: number }>({
  id: "obv",
  name: "On-Balance Volume",
  shortName: "OBV",
  category: "volume",
  keywords: ["on balance", "obv"],
  description: "Running total that adds volume on up closes and subtracts it on down closes. Starts at 0 on the first loaded bar, so the slope matters, not the level.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "obv",
  params: [],
  outputs: [{ key: "obv", label: "OBV", plot: "line", color: C.blue, format: "volume" }],
  warmup: () => 1,
  init: () => ({ prevClose: NaN, total: 0 }),
  next(s, bar, w) {
    // SRS §9.3: OBV updates from the previous cumulative value.
    if (isNum(s.prevClose) && isNum(bar.volume)) {
      if (bar.close > s.prevClose) s.total += bar.volume;
      else if (bar.close < s.prevClose) s.total -= bar.volume;
    }
    if (isNum(bar.close)) s.prevClose = bar.close;
    w.set(0, isNum(bar.volume) ? s.total : NaN);
  },
});

/** Close Location Value: where the close is in the bar's range, -1..1. A flat bar counts as 0. */
const clv = (h: number, l: number, c: number) => (h === l ? 0 : (c - l - (h - c)) / (h - l));

export const accumulationDistribution = defineIndicator<{ total: number }>({
  id: "ad",
  name: "Accumulation/Distribution",
  shortName: "A/D",
  category: "volume",
  keywords: ["accumulation", "distribution", "adl", "chaikin"],
  description: "Running total of volume weighted by where each bar closes within its range.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "ad",
  params: [],
  outputs: [{ key: "ad", label: "A/D", plot: "line", color: "#999915", format: "volume" }],
  warmup: () => 1,
  init: () => ({ total: 0 }),
  next(s, bar, w) {
    const mfv = clv(bar.high, bar.low, bar.close) * bar.volume;
    if (isNum(mfv)) s.total += mfv;
    w.set(0, isNum(mfv) ? s.total : NaN);
  },
});

/* ------------------------------------------------------------------------------------------------
 * VWAP (anchored to a period; resets at each new period)
 * --------------------------------------------------------------------------------------------- */

interface VwapState { period: number; pv: number; v: number; pv2: number }
export const vwap = defineIndicator<VwapState>({
  id: "vwap",
  name: "Volume Weighted Average Price",
  shortName: "VWAP",
  category: "volume",
  alsoIn: ["trend"],
  keywords: ["vwap", "volume weighted", "anchored"],
  description: "Average price weighted by volume since the start of the session (UTC day), week or month, with optional standard-deviation bands.",
  placement: { default: "overlay", allowed: ["overlay"] },
  scaleGroup: "price",
  params: [
    {
      key: "anchor", label: "Anchor period", type: "select", default: "day",
      options: [{ value: "day", label: "Session (day)" }, { value: "week", label: "Week" }, { value: "month", label: "Month" }],
    },
    source("hlc3"),
    mult(1, "Bands multiplier", "bandMult"),
  ],
  outputs: [
    { key: "vwap", label: "VWAP", plot: "line", color: C.blue, lineWidth: 2, segmented: true, format: "price" },
    { key: "upper", label: "Upper band", plot: "line", color: C.green, segmented: true, hidden: true, format: "price" },
    { key: "lower", label: "Lower band", plot: "line", color: C.green, segmented: true, hidden: true, format: "price" },
  ],
  warmup: () => 1,
  init: () => ({ period: NaN, pv: 0, v: 0, pv2: 0 }),
  next(s, bar, w, p) {
    const id = periodId(bar.time, p.anchor as PeriodUnit);
    if (id !== s.period) {
      // New anchor period: start over, and don't connect the line to the previous period.
      s.period = id; s.pv = 0; s.v = 0; s.pv2 = 0;
      for (let k = 0; k < 3; k++) w.breakAt(k);
    }
    const price = sourceOf(bar, src(p));
    if (isNum(price) && isNum(bar.volume)) {
      s.pv += price * bar.volume;
      s.v += bar.volume;
      s.pv2 += price * price * bar.volume;
    }
    const v = safeDiv(s.pv, s.v);
    const dev = Math.sqrt(Math.max(0, safeDiv(s.pv2, s.v) - v * v)) * numP(p, "bandMult");
    w.set(0, v);
    w.set(1, v + dev);
    w.set(2, v - dev);
  },
});

/* ------------------------------------------------------------------------------------------------
 * Money Flow Index, Chaikin Money Flow
 * --------------------------------------------------------------------------------------------- */

export const mfi = defineIndicator<{ prevTp: number; up: Sum; down: Sum }>({
  id: "mfi",
  name: "Money Flow Index",
  shortName: "MFI",
  category: "volume",
  keywords: ["money flow", "volume rsi"],
  description: "A volume-weighted RSI: money flowing in on rising typical prices versus out on falling ones, 0–100.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "0-100",
  params: [length(14)],
  outputs: [{ key: "mfi", label: "MFI", plot: "line", color: C.purple }],
  levels: [{ key: "upper", label: "Overbought", value: () => 80, color: C.grey }, { key: "lower", label: "Oversold", value: () => 20, color: C.grey }],
  fills: [{ key: "band", label: "Background", upper: { level: "upper" }, lower: { level: "lower" }, color: C.purple, opacity: 0.08 }],
  warmup: (p) => int(p, "length") + 1,
  init: (p) => ({ prevTp: NaN, up: sumNew(int(p, "length")), down: sumNew(int(p, "length")) }),
  next(s, bar, w) {
    const tp = (bar.high + bar.low + bar.close) / 3;
    const change = tp - s.prevTp;
    if (isNum(tp)) s.prevTp = tp;
    const flow = tp * bar.volume;
    const up = sumNext(s.up, isNum(change) ? (change > 0 ? flow : 0) : NaN);
    const down = sumNext(s.down, isNum(change) ? (change < 0 ? flow : 0) : NaN);
    // No outflow at all: 100 (all money flowed in). No flow either way: undefined.
    w.set(0, !isNum(up) || !isNum(down) ? NaN : down === 0 ? (up === 0 ? NaN : 100) : 100 - 100 / (1 + up / down));
  },
});

export const chaikinMoneyFlow = defineIndicator<{ mfv: Sum; vol: Sum }>({
  id: "cmf",
  name: "Chaikin Money Flow",
  shortName: "CMF",
  category: "volume",
  keywords: ["chaikin", "money flow"],
  description: "Accumulation/distribution volume over the last N bars divided by total volume, −1…1.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "cmf",
  params: [length(20)],
  outputs: [{ key: "cmf", label: "CMF", plot: "line", color: C.green }],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ mfv: sumNew(int(p, "length")), vol: sumNew(int(p, "length")) }),
  next(s, bar, w) {
    w.set(0, safeDiv(sumNext(s.mfv, clv(bar.high, bar.low, bar.close) * bar.volume), sumNext(s.vol, bar.volume)));
  },
});

/* ------------------------------------------------------------------------------------------------
 * Volume Oscillator, Volume Rate of Change, Ease of Movement, Force Index
 * --------------------------------------------------------------------------------------------- */

export const volumeOscillator = defineIndicator<{ fast: Ema; slow: Ema }>({
  id: "vol-osc",
  name: "Volume Oscillator",
  shortName: "Vol Osc",
  category: "volume",
  keywords: ["volume oscillator", "pvo"],
  description: "Percent difference between a fast and a slow EMA of volume.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "vol-osc",
  params: [length(5, "Short length", "short"), length(10, "Long length", "long")],
  outputs: [{ key: "osc", label: "Volume oscillator", plot: "line", color: C.blue, format: "percent" }],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => Math.max(int(p, "short"), int(p, "long")),
  init: (p) => ({ fast: emaNew(int(p, "short")), slow: emaNew(int(p, "long")) }),
  next(s, bar, w) {
    const f = emaNext(s.fast, bar.volume), sl = emaNext(s.slow, bar.volume);
    w.set(0, 100 * safeDiv(f - sl, sl));
  },
});

export const volumeRoc = defineIndicator<{ h: Window }>({
  id: "vroc",
  name: "Volume Rate of Change",
  shortName: "VROC",
  category: "volume",
  keywords: ["volume roc", "rate of change"],
  description: "Percent change of volume compared with N bars ago.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "vroc",
  params: [length(14)],
  outputs: [{ key: "vroc", label: "VROC", plot: "line", color: C.blue, format: "percent" }],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => int(p, "length") + 1,
  init: (p) => ({ h: historyNew(int(p, "length")) }),
  next(s, bar, w, p) {
    historyPush(s.h, bar.volume);
    const old = historyAgo(s.h, int(p, "length"));
    w.set(0, 100 * safeDiv(bar.volume - old, old));
  },
});

export const easeOfMovement = defineIndicator<{ prevMid: number; sma: Sma }>({
  id: "eom",
  name: "Ease of Movement",
  shortName: "EOM",
  category: "volume",
  keywords: ["ease of movement", "emv"],
  description: "How easily price moves: midpoint change times range, divided by volume, then averaged.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "eom",
  params: [length(14), { key: "divisor", label: "Divisor", type: "number", default: 10000, min: 1, max: 1e12, inLabel: false }],
  outputs: [{ key: "eom", label: "EOM", plot: "line", color: "#43a047" }],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => int(p, "length") + 1,
  init: (p) => ({ prevMid: NaN, sma: smaNew(int(p, "length")) }),
  next(s, bar, w, p) {
    const mid = (bar.high + bar.low) / 2;
    const raw = safeDiv(numP(p, "divisor") * (mid - s.prevMid) * (bar.high - bar.low), bar.volume);
    if (isNum(mid)) s.prevMid = mid;
    w.set(0, smaNext(s.sma, raw));
  },
});

export const forceIndex = defineIndicator<{ prevClose: number; e: Ema }>({
  id: "force",
  name: "Force Index",
  shortName: "FI",
  category: "volume",
  keywords: ["force index", "elder"],
  description: "EMA of price change times volume (Alexander Elder).",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "force",
  params: [length(13)],
  outputs: [{ key: "fi", label: "Force index", plot: "line", color: "#f23645", format: "volume" }],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => int(p, "length") + 1,
  init: (p) => ({ prevClose: NaN, e: emaNew(int(p, "length")) }),
  next(s, bar, w) {
    const raw = (bar.close - s.prevClose) * bar.volume;
    if (isNum(bar.close)) s.prevClose = bar.close;
    w.set(0, emaNext(s.e, raw));
  },
});

/* ------------------------------------------------------------------------------------------------
 * Negative / Positive Volume Index
 * --------------------------------------------------------------------------------------------- */

function volumeIndex(id: string, name: string, shortName: string, negative: boolean): IndicatorDefinition<{ prevClose: number; prevVol: number; index: number; signal: Ema }> {
  return defineIndicator({
    id,
    name,
    shortName,
    category: "volume",
    keywords: [negative ? "nvi" : "pvi", "volume index"],
    description: negative
      ? "Index that changes only on bars where volume falls (said to follow 'smart money'). Starts at 1000, with an EMA signal."
      : "Index that changes only on bars where volume rises (said to follow the crowd). Starts at 1000, with an EMA signal.",
    placement: { default: "pane", allowed: ["pane"] },
    scaleGroup: id,
    params: [length(255, "Signal EMA length", "signal")],
    outputs: [
      { key: "index", label: shortName, plot: "line", color: C.blue },
      { key: "signal", label: "Signal", plot: "line", color: C.orange },
    ],
    warmup: (p) => int(p, "signal"),
    init: (p) => ({ prevClose: NaN, prevVol: NaN, index: 1000, signal: emaNew(int(p, "signal")) }),
    next(s, bar, w) {
      if (isNum(s.prevClose) && isNum(bar.volume) && isNum(s.prevVol)) {
        const changed = negative ? bar.volume < s.prevVol : bar.volume > s.prevVol;
        if (changed) s.index += safeDiv(bar.close - s.prevClose, s.prevClose) * s.index || 0;
      }
      if (isNum(bar.close)) s.prevClose = bar.close;
      if (isNum(bar.volume)) s.prevVol = bar.volume;
      w.set(0, s.index);
      w.set(1, emaNext(s.signal, s.index));
    },
  });
}
export const nvi = volumeIndex("nvi", "Negative Volume Index", "NVI", true);
export const pvi = volumeIndex("pvi", "Positive Volume Index", "PVI", false);

export const VOLUME: IndicatorDefinition[] = [
  volume, obv, vwap, mfi, accumulationDistribution, chaikinMoneyFlow, volumeOscillator, volumeRoc, easeOfMovement, nvi, pvi, forceIndex,
] as IndicatorDefinition[];
