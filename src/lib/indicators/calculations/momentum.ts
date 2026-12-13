import {
  emaNew, emaNext, historyAgo, historyNew, historyPush, isNum, maNew, maNext, rmaNew, rmaNext, safeDiv, smaNew, smaNext,
  sourceOf, sumNew, sumNext, windowMax, windowMean, windowMeanDev, windowMin, windowNew, windowPush,
  type Ema, type Ma, type Sma, type Sum, type Window,
} from "../core/primitives";
import type { IndicatorDefinition, LevelDef, MaType, Params, SelectParam } from "../core/types";
import { C, defineIndicator, int, length, level, numP, source, src } from "./common";

/**
 * Momentum indicators (Indicator Engine SRS §2.2). Formulas follow TradingView's built-ins.
 */

/** Horizontal levels whose values come from params (e.g. RSI upper band = params.upper). */
const paramLevel = (key: string, label: string, color: string = C.grey): LevelDef => ({ key, label, value: (p) => numP(p, key), color });

/* ------------------------------------------------------------------------------------------------
 * RSI (TradingView "Relative Strength Index"; SRS §5.2)
 * --------------------------------------------------------------------------------------------- */

const SMOOTHING: SelectParam = {
  key: "smoothing",
  label: "Smoothing line",
  type: "select",
  default: "none",
  options: [
    { value: "none", label: "None" },
    { value: "sma", label: "SMA" },
    { value: "ema", label: "EMA" },
    { value: "wma", label: "WMA" },
    { value: "rma", label: "SMMA (RMA)" },
  ],
  inLabel: false,
};

/** One RSI step: Wilder averages of gains and losses. No losses at all = 100, no gains = 0. */
interface RsiCore { prev: number; up: Ema; down: Ema }
const rsiCoreNew = (len: number): RsiCore => ({ prev: NaN, up: rmaNew(len), down: rmaNew(len) });
function rsiCoreNext(s: RsiCore, v: number): number {
  const change = v - s.prev;
  if (isNum(v)) s.prev = v;
  if (!isNum(change)) return NaN;
  const up = rmaNext(s.up, Math.max(change, 0));
  const down = rmaNext(s.down, -Math.min(change, 0));
  if (!isNum(up) || !isNum(down)) return NaN;
  return down === 0 ? 100 : up === 0 ? 0 : 100 - 100 / (1 + up / down);
}

export const rsi = defineIndicator<{ core: RsiCore; ma: Ma | null }>({
  id: "rsi",
  name: "Relative Strength Index",
  shortName: "RSI",
  category: "momentum",
  keywords: ["overbought", "oversold", "wilder"],
  description: "Speed of price changes on a 0–100 scale. Above 70 is often called overbought, below 30 oversold.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "0-100",
  params: [length(14), source(), level("upper", "Upper band", 70, 0, 100), level("middle", "Middle band", 50, 0, 100), level("lower", "Lower band", 30, 0, 100), SMOOTHING, { ...length(14, "Smoothing length", "maLength", 500), inLabel: false }],
  outputs: [
    { key: "rsi", label: "RSI", plot: "line", color: C.purple },
    { key: "ma", label: "RSI-based MA", plot: "line", color: "#fdd835" },
  ],
  levels: [paramLevel("upper", "Upper band"), paramLevel("middle", "Middle band"), paramLevel("lower", "Lower band")],
  fills: [{ key: "band", label: "Background", upper: { level: "upper" }, lower: { level: "lower" }, color: C.purple, opacity: 0.08 }],
  warmup: (p) => int(p, "length") + 1,
  init: (p) => ({ core: rsiCoreNew(int(p, "length")), ma: p.smoothing === "none" ? null : maNew(p.smoothing as MaType, int(p, "maLength")) }),
  next(s, bar, w, p) {
    const v = rsiCoreNext(s.core, sourceOf(bar, src(p)));
    w.set(0, v);
    if (s.ma && isNum(v)) w.set(1, maNext(s.ma, v));
  },
});

/* ------------------------------------------------------------------------------------------------
 * Stochastic, Stochastic RSI
 * --------------------------------------------------------------------------------------------- */

/** Raw %K: where the close sits in the high-low range of the window. Flat range = no value. */
const stochRaw = (close: number, hi: number, lo: number) => 100 * safeDiv(close - lo, hi - lo);

export const stochastic = defineIndicator<{ h: Window; l: Window; k: Sma; d: Sma }>({
  id: "stoch",
  name: "Stochastic Oscillator",
  shortName: "Stoch",
  category: "momentum",
  keywords: ["stochastic", "%k", "%d"],
  description: "Where the close sits within the recent high–low range (0–100), with a smoothed signal line.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "0-100",
  params: [length(14, "%K length", "kLength"), length(1, "%K smoothing", "kSmooth", 200), length(3, "%D smoothing", "dSmooth", 200), level("upper", "Upper band", 80, 0, 100), level("lower", "Lower band", 20, 0, 100)],
  outputs: [
    { key: "k", label: "%K", plot: "line", color: C.blue },
    { key: "d", label: "%D", plot: "line", color: C.orange },
  ],
  levels: [paramLevel("upper", "Upper band"), { key: "middle", label: "Middle band", value: () => 50, color: C.grey }, paramLevel("lower", "Lower band")],
  fills: [{ key: "band", label: "Background", upper: { level: "upper" }, lower: { level: "lower" }, color: C.blue, opacity: 0.08 }],
  warmup: (p) => int(p, "kLength") + int(p, "kSmooth") + int(p, "dSmooth") - 2,
  init: (p) => ({ h: windowNew(int(p, "kLength")), l: windowNew(int(p, "kLength")), k: smaNew(int(p, "kSmooth")), d: smaNew(int(p, "dSmooth")) }),
  next(s, bar, w) {
    windowPush(s.h, bar.high);
    windowPush(s.l, bar.low);
    const k = smaNext(s.k, stochRaw(bar.close, windowMax(s.h), windowMin(s.l)));
    w.set(0, k);
    w.set(1, smaNext(s.d, k));
  },
});

export const stochasticRsi = defineIndicator<{ rsi: RsiCore; w: Window; k: Sma; d: Sma }>({
  id: "stoch-rsi",
  name: "Stochastic RSI",
  shortName: "Stoch RSI",
  category: "momentum",
  keywords: ["stochrsi", "stochastic", "rsi"],
  description: "The Stochastic formula applied to RSI values instead of price: a faster, more sensitive oscillator.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "0-100",
  params: [length(3, "K", "kSmooth", 200), length(3, "D", "dSmooth", 200), length(14, "RSI length", "rsiLength"), length(14, "Stochastic length", "stochLength"), source(), level("upper", "Upper band", 80, 0, 100), level("lower", "Lower band", 20, 0, 100)],
  outputs: [
    { key: "k", label: "K", plot: "line", color: C.blue },
    { key: "d", label: "D", plot: "line", color: C.orange },
  ],
  levels: [paramLevel("upper", "Upper band"), { key: "middle", label: "Middle band", value: () => 50, color: C.grey }, paramLevel("lower", "Lower band")],
  fills: [{ key: "band", label: "Background", upper: { level: "upper" }, lower: { level: "lower" }, color: C.blue, opacity: 0.08 }],
  warmup: (p) => int(p, "rsiLength") + int(p, "stochLength") + int(p, "kSmooth") + int(p, "dSmooth") - 2,
  init: (p) => ({ rsi: rsiCoreNew(int(p, "rsiLength")), w: windowNew(int(p, "stochLength")), k: smaNew(int(p, "kSmooth")), d: smaNew(int(p, "dSmooth")) }),
  next(s, bar, w, p) {
    const r = rsiCoreNext(s.rsi, sourceOf(bar, src(p)));
    if (!isNum(r)) return; // RSI warming up: the stochastic window starts with the first RSI value
    windowPush(s.w, r);
    const k = smaNext(s.k, stochRaw(r, windowMax(s.w), windowMin(s.w)));
    w.set(0, k);
    w.set(1, smaNext(s.d, k));
  },
});

/* ------------------------------------------------------------------------------------------------
 * CCI, ROC, Momentum, Williams %R
 * --------------------------------------------------------------------------------------------- */

export const cci = defineIndicator<{ w: Window }>({
  id: "cci",
  name: "Commodity Channel Index",
  shortName: "CCI",
  category: "momentum",
  keywords: ["commodity channel"],
  description: "How far price is from its average, measured in mean deviations. ±100 are the usual reference levels.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "cci",
  params: [length(20), source("hlc3"), level("upper", "Upper band", 100), level("lower", "Lower band", -100)],
  outputs: [{ key: "cci", label: "CCI", plot: "line", color: C.sky }],
  levels: [paramLevel("upper", "Upper band"), { key: "zero", label: "Zero line", value: () => 0, color: C.grey }, paramLevel("lower", "Lower band")],
  fills: [{ key: "band", label: "Background", upper: { level: "upper" }, lower: { level: "lower" }, color: C.sky, opacity: 0.08 }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ w: windowNew(int(p, "length")) }),
  next(s, bar, w, p) {
    const v = sourceOf(bar, src(p));
    windowPush(s.w, v);
    w.set(0, safeDiv(v - windowMean(s.w), 0.015 * windowMeanDev(s.w)));
  },
});

function changeOver(id: string, name: string, shortName: string, description: string, def: number, pct: boolean): IndicatorDefinition<{ h: Window }> {
  return defineIndicator({
    id,
    name,
    shortName,
    category: "momentum",
    keywords: pct ? ["roc", "rate of change", "percent"] : ["momentum", "mom"],
    description,
    placement: { default: "pane", allowed: ["pane"] },
    scaleGroup: id,
    params: [length(def), source()],
    outputs: [{ key: id, label: shortName, plot: "line", color: C.sky, format: pct ? "percent" : "number" }],
    levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
    warmup: (p) => int(p, "length") + 1,
    init: (p) => ({ h: historyNew(int(p, "length")) }),
    next(s, bar, w, p) {
      const v = sourceOf(bar, src(p));
      historyPush(s.h, v);
      const old = historyAgo(s.h, int(p, "length"));
      w.set(0, pct ? 100 * safeDiv(v - old, old) : v - old);
    },
  });
}
export const roc = changeOver("roc", "Rate of Change", "ROC", "Percent change of price compared with N bars ago.", 9, true);
export const momentum = changeOver("mom", "Momentum", "Mom", "Price minus the price N bars ago.", 10, false);

export const williamsR = defineIndicator<{ h: Window; l: Window }>({
  id: "willr",
  name: "Williams %R",
  shortName: "%R",
  category: "momentum",
  keywords: ["williams", "percent r"],
  description: "Where the close sits in the recent high–low range, from 0 (at the high) to −100 (at the low).",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "willr",
  params: [length(14), level("upper", "Upper band", -20, -100, 0), level("lower", "Lower band", -80, -100, 0)],
  outputs: [{ key: "r", label: "%R", plot: "line", color: C.purple }],
  levels: [paramLevel("upper", "Upper band"), { key: "middle", label: "Middle band", value: () => -50, color: C.grey }, paramLevel("lower", "Lower band")],
  fills: [{ key: "band", label: "Background", upper: { level: "upper" }, lower: { level: "lower" }, color: C.purple, opacity: 0.08 }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ h: windowNew(int(p, "length")), l: windowNew(int(p, "length")) }),
  next(s, bar, w) {
    windowPush(s.h, bar.high);
    windowPush(s.l, bar.low);
    const hi = windowMax(s.h), lo = windowMin(s.l);
    w.set(0, 100 * safeDiv(bar.close - hi, hi - lo));
  },
});

/* ------------------------------------------------------------------------------------------------
 * Awesome Oscillator, Ultimate Oscillator
 * --------------------------------------------------------------------------------------------- */

export const awesomeOscillator = defineIndicator<{ fast: Sma; slow: Sma; prev: number }>({
  id: "ao",
  name: "Awesome Oscillator",
  shortName: "AO",
  category: "momentum",
  keywords: ["awesome", "bill williams"],
  description: "5-bar minus 34-bar simple average of the bar midpoint. Green bars rise, red bars fall.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "ao",
  params: [length(5, "Fast length", "fast"), length(34, "Slow length", "slow")],
  outputs: [{ key: "ao", label: "AO", plot: "histogram", color: C.green, palette: [{ key: "falling", label: "Falling", color: C.red }] }],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => Math.max(int(p, "fast"), int(p, "slow")),
  init: (p) => ({ fast: smaNew(int(p, "fast")), slow: smaNew(int(p, "slow")), prev: NaN }),
  next(s, bar, w) {
    const mid = (bar.high + bar.low) / 2;
    const ao = smaNext(s.fast, mid) - smaNext(s.slow, mid);
    w.set(0, ao);
    if (isNum(ao)) {
      w.color(0, isNum(s.prev) && ao < s.prev ? 1 : 0);
      s.prev = ao;
    }
  },
});

export const ultimateOscillator = defineIndicator<{ prevClose: number; bp: Sum[]; tr: Sum[] }>({
  id: "uo",
  name: "Ultimate Oscillator",
  shortName: "UO",
  category: "momentum",
  keywords: ["ultimate", "larry williams"],
  description: "Buying pressure averaged over three lengths (7, 14, 28 by default), weighted 4:2:1, on a 0–100 scale.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "0-100",
  params: [length(7, "Fast length", "fast"), length(14, "Middle length", "middle"), length(28, "Slow length", "slow")],
  outputs: [{ key: "uo", label: "UO", plot: "line", color: "#f44336" }],
  levels: [{ key: "upper", label: "Upper band", value: () => 70, color: C.grey }, { key: "lower", label: "Lower band", value: () => 30, color: C.grey }],
  warmup: (p) => Math.max(int(p, "fast"), int(p, "middle"), int(p, "slow")) + 1,
  init: (p) => {
    const lens = [int(p, "fast"), int(p, "middle"), int(p, "slow")];
    return { prevClose: NaN, bp: lens.map(sumNew), tr: lens.map(sumNew) };
  },
  next(s, bar, w) {
    const pc = s.prevClose;
    s.prevClose = bar.close;
    // No previous close: buying pressure and range are undefined for this bar.
    const bp = isNum(pc) ? bar.close - Math.min(bar.low, pc) : NaN;
    const tr = isNum(pc) ? Math.max(bar.high, pc) - Math.min(bar.low, pc) : NaN;
    const avg = [0, 1, 2].map((i) => safeDiv(sumNext(s.bp[i], bp), sumNext(s.tr[i], tr)));
    w.set(0, (100 * (4 * avg[0] + 2 * avg[1] + avg[2])) / 7);
  },
});

/* ------------------------------------------------------------------------------------------------
 * True Strength Index, Fisher Transform, Know Sure Thing
 * --------------------------------------------------------------------------------------------- */

export const tsi = defineIndicator<{ prev: number; pc1: Ema; pc2: Ema; apc1: Ema; apc2: Ema; signal: Ema }>({
  id: "tsi",
  name: "True Strength Index",
  shortName: "TSI",
  category: "momentum",
  keywords: ["true strength"],
  description: "Double-smoothed price change divided by double-smoothed absolute change (−100…100), with a signal line.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "tsi",
  params: [length(25, "Long length", "long"), length(13, "Short length", "short"), length(13, "Signal length", "signal"), source()],
  outputs: [
    { key: "tsi", label: "TSI", plot: "line", color: C.blue },
    { key: "signal", label: "Signal", plot: "line", color: C.red },
  ],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => int(p, "long") + int(p, "short") + int(p, "signal"),
  init: (p) => ({ prev: NaN, pc1: emaNew(int(p, "long")), pc2: emaNew(int(p, "short")), apc1: emaNew(int(p, "long")), apc2: emaNew(int(p, "short")), signal: emaNew(int(p, "signal")) }),
  next(s, bar, w, p) {
    const v = sourceOf(bar, src(p));
    const pc = v - s.prev;
    if (isNum(v)) s.prev = v;
    if (!isNum(pc)) return;
    const a = emaNext(s.pc1, pc);
    const b = emaNext(s.apc1, Math.abs(pc));
    const num = isNum(a) ? emaNext(s.pc2, a) : NaN;
    const den = isNum(b) ? emaNext(s.apc2, b) : NaN;
    const t = 100 * safeDiv(num, den);
    w.set(0, t);
    if (isNum(t)) w.set(1, emaNext(s.signal, t));
  },
});

export const fisherTransform = defineIndicator<{ w: Window; value: number; fish: number }>({
  id: "fisher",
  name: "Fisher Transform",
  shortName: "Fisher",
  category: "momentum",
  keywords: ["fisher", "ehlers"],
  description: "Turns the bar midpoint's position in its recent range into a sharper, near-normal oscillator. The trigger is the previous value.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "fisher",
  params: [length(9)],
  outputs: [
    { key: "fisher", label: "Fisher", plot: "line", color: C.blue },
    { key: "trigger", label: "Trigger", plot: "line", color: C.orange },
  ],
  levels: [1.5, 0.75, 0, -0.75, -1.5].map((v, i) => ({ key: `l${i}`, label: `Level ${v}`, value: () => v, color: v === 0 ? C.grey : "#e91e63" })),
  warmup: (p) => int(p, "length"),
  init: (p) => ({ w: windowNew(int(p, "length")), value: 0, fish: 0 }),
  next(s, bar, w) {
    const mid = (bar.high + bar.low) / 2;
    windowPush(s.w, mid);
    const hi = windowMax(s.w), lo = windowMin(s.w);
    if (!isNum(hi) || !isNum(mid)) return;
    // A flat range carries no information: treat the position as the middle (0 after centring).
    const pos = hi === lo ? 0 : (mid - lo) / (hi - lo) - 0.5;
    let value = 0.66 * pos + 0.67 * s.value;
    value = value > 0.99 ? 0.999 : value < -0.99 ? -0.999 : value; // keep log() finite
    const prevFish = s.fish;
    const fish = 0.5 * Math.log((1 + value) / (1 - value)) + 0.5 * prevFish;
    s.value = value;
    s.fish = fish;
    w.set(0, fish);
    w.set(1, prevFish);
  },
});

const KST_PARAMS = [
  length(10, "ROC 1 length", "roc1"), length(15, "ROC 2 length", "roc2"), length(20, "ROC 3 length", "roc3"), length(30, "ROC 4 length", "roc4"),
  length(10, "SMA 1 length", "sma1"), length(10, "SMA 2 length", "sma2"), length(10, "SMA 3 length", "sma3"), length(15, "SMA 4 length", "sma4"),
  length(9, "Signal length", "signal"),
].map((d) => ({ ...d, inLabel: false }));
export const kst = defineIndicator<{ h: Window; smas: Sma[]; signal: Sma }>({
  id: "kst",
  name: "Know Sure Thing",
  shortName: "KST",
  category: "momentum",
  keywords: ["know sure thing", "pring"],
  description: "Weighted sum of four smoothed rates of change (Martin Pring), with a signal line.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "kst",
  params: [...KST_PARAMS, source()],
  outputs: [
    { key: "kst", label: "KST", plot: "line", color: "#009688" },
    { key: "signal", label: "Signal", plot: "line", color: "#f44336" },
  ],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => Math.max(...[1, 2, 3, 4].map((i) => int(p, `roc${i}`) + int(p, `sma${i}`))) + int(p, "signal"),
  init: (p: Params) => ({
    h: historyNew(Math.max(int(p, "roc1"), int(p, "roc2"), int(p, "roc3"), int(p, "roc4"))),
    smas: [1, 2, 3, 4].map((i) => smaNew(int(p, `sma${i}`))),
    signal: smaNew(int(p, "signal")),
  }),
  next(s, bar, w, p) {
    const v = sourceOf(bar, src(p));
    historyPush(s.h, v);
    let k = 0;
    for (let i = 0; i < 4; i++) {
      const old = historyAgo(s.h, int(p, `roc${i + 1}`));
      k += (i + 1) * smaNext(s.smas[i], 100 * safeDiv(v - old, old));
    }
    w.set(0, k);
    if (isNum(k)) w.set(1, smaNext(s.signal, k));
  },
});

export const MOMENTUM: IndicatorDefinition[] = [
  rsi, stochastic, stochasticRsi, cci, roc, momentum, williamsR, awesomeOscillator, ultimateOscillator, tsi, fisherTransform, kst,
] as IndicatorDefinition[];
