import {
  historyAgo, historyNew, historyPush, isNum, safeDiv, sourceOf, windowMax, windowMean, windowMin, windowNew, windowPush,
  windowReady, windowEach, windowRegression, windowStdev,
  type Window,
} from "../core/primitives";
import { periodId, type PeriodUnit } from "../core/periods";
import type { IndicatorDefinition, InstrumentParam } from "../core/types";
import { C, defineIndicator, int, length, source, src } from "./common";

/**
 * Statistical indicators (Indicator Engine SRS §2.6).
 * Linear Regression and Standard Deviation live in trend.ts / volatility.ts and are also listed here.
 */

export const zScore = defineIndicator<{ w: Window }>({
  id: "zscore",
  name: "Z-Score",
  shortName: "Z",
  category: "statistical",
  keywords: ["z score", "standard score", "deviation"],
  description: "How many standard deviations the source is from its N-bar average.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "zscore",
  params: [length(20), source()],
  outputs: [{ key: "z", label: "Z-score", plot: "line", color: C.blue }],
  levels: [2, 0, -2].map((v, i) => ({ key: `l${i}`, label: `Level ${v}`, value: () => v, color: C.grey })),
  warmup: (p) => int(p, "length"),
  init: (p) => ({ w: windowNew(int(p, "length")) }),
  next(s, bar, w, p) {
    const v = sourceOf(bar, src(p));
    windowPush(s.w, v);
    w.set(0, safeDiv(v - windowMean(s.w), windowStdev(s.w)));
  },
});

export const linRegSlope = defineIndicator<{ w: Window }>({
  id: "linreg-slope",
  name: "Linear Regression Slope",
  shortName: "LR Slope",
  category: "statistical",
  keywords: ["slope", "regression"],
  description: "Slope per bar of the least-squares line through the last N prices.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "linreg-slope",
  params: [length(20), source()],
  outputs: [{ key: "slope", label: "Slope", plot: "line", color: C.blue }],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ w: windowNew(int(p, "length")) }),
  next(s, bar, w, p) {
    windowPush(s.w, sourceOf(bar, src(p)));
    w.set(0, windowRegression(s.w).slope);
  },
});

export const standardError = defineIndicator<{ w: Window }>({
  id: "std-error",
  name: "Standard Error",
  shortName: "StdErr",
  category: "statistical",
  keywords: ["standard error", "regression error"],
  description: "Standard error of the least-squares line through the last N prices: how tightly price follows the line.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "std-error",
  params: [length(20), source()],
  outputs: [{ key: "se", label: "Standard error", plot: "line", color: C.purple, format: "price" }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ w: windowNew(Math.max(3, int(p, "length"))) }),
  next(s, bar, w, p) {
    windowPush(s.w, sourceOf(bar, src(p)));
    w.set(0, windowRegression(s.w).stdErr);
  },
});

/* ------------------------------------------------------------------------------------------------
 * Two-instrument statistics: Correlation and Beta
 * --------------------------------------------------------------------------------------------- */

const COMPARE: InstrumentParam = { key: "symbol", label: "Compare with", type: "instrument", default: "binance:ETHUSDT" };

/** Pearson correlation of two equally sized, complete windows. */
function pearson(a: Window, b: Window): number {
  if (!windowReady(a) || !windowReady(b)) return NaN;
  const ma = windowMean(a), mb = windowMean(b);
  const xa: number[] = [], xb: number[] = [];
  windowEach(a, (v) => xa.push(v - ma));
  windowEach(b, (v) => xb.push(v - mb));
  let cov = 0, va = 0, vb = 0;
  for (let i = 0; i < xa.length; i++) { cov += xa[i] * xb[i]; va += xa[i] * xa[i]; vb += xb[i] * xb[i]; }
  return safeDiv(cov, Math.sqrt(va * vb));
}

export const correlation = defineIndicator<{ a: Window; b: Window }>({
  id: "correlation",
  name: "Correlation Coefficient",
  shortName: "Corr",
  category: "statistical",
  keywords: ["correlation", "pearson", "compare"],
  description: "Pearson correlation (−1…1) between this chart's source and another symbol's close over N bars. Bars the other symbol lacks are gaps.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "correlation",
  params: [COMPARE, length(20), source()],
  outputs: [{ key: "corr", label: "Correlation", plot: "line", color: C.blue }],
  levels: [1, 0, -1].map((v, i) => ({ key: `l${i}`, label: `Level ${v}`, value: () => v, color: C.grey })),
  compareParam: "symbol",
  warmup: (p) => int(p, "length"),
  init: (p) => ({ a: windowNew(int(p, "length")), b: windowNew(int(p, "length")) }),
  next(s, bar, w, p) {
    windowPush(s.a, sourceOf(bar, src(p)));
    windowPush(s.b, bar.compare);
    w.set(0, pearson(s.a, s.b));
  },
});

export const beta = defineIndicator<{ prevA: number; prevB: number; a: Window; b: Window }>({
  id: "beta",
  name: "Beta",
  shortName: "Beta",
  category: "statistical",
  keywords: ["beta", "covariance", "market sensitivity", "compare"],
  description: "How much this symbol's returns move per 1% move in the compare symbol: cov(returns) / var(compare returns) over N bars.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "beta",
  params: [COMPARE, length(20)],
  outputs: [{ key: "beta", label: "Beta", plot: "line", color: C.orange }],
  levels: [{ key: "one", label: "Beta 1", value: () => 1, color: C.grey }, { key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  compareParam: "symbol",
  warmup: (p) => int(p, "length") + 1,
  init: (p) => ({ prevA: NaN, prevB: NaN, a: windowNew(int(p, "length")), b: windowNew(int(p, "length")) }),
  next(s, bar, w) {
    const ra = safeDiv(bar.close - s.prevA, s.prevA);
    const rb = safeDiv(bar.compare - s.prevB, s.prevB);
    s.prevA = bar.close;
    s.prevB = bar.compare;
    windowPush(s.a, ra);
    windowPush(s.b, rb);
    if (!windowReady(s.a) || !windowReady(s.b)) return;
    const ma = windowMean(s.a), mb = windowMean(s.b);
    const xa: number[] = [];
    windowEach(s.a, (v) => xa.push(v - ma));
    let cov = 0, vb = 0;
    windowEach(s.b, (v, i) => { cov += xa[i] * (v - mb); vb += (v - mb) * (v - mb); });
    w.set(0, safeDiv(cov, vb));
  },
});

/* ------------------------------------------------------------------------------------------------
 * Range and change
 * --------------------------------------------------------------------------------------------- */

export const historicalRange = defineIndicator<{ h: Window; l: Window }>({
  id: "hist-range",
  name: "Historical Range",
  shortName: "Range",
  category: "statistical",
  keywords: ["range", "high low"],
  description: "Highest high minus lowest low over the last N bars.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "hist-range",
  params: [length(20)],
  outputs: [{ key: "range", label: "Range", plot: "line", color: C.amber, format: "price" }],
  warmup: (p) => int(p, "length"),
  init: (p) => ({ h: windowNew(int(p, "length")), l: windowNew(int(p, "length")) }),
  next(s, bar, w) {
    windowPush(s.h, bar.high);
    windowPush(s.l, bar.low);
    w.set(0, windowMax(s.h) - windowMin(s.l));
  },
});

export const percentChange = defineIndicator<{ h: Window; period: number; ref: number; lastClose: number }>({
  id: "pct-change",
  name: "Percentage Change",
  shortName: "% Chg",
  category: "statistical",
  keywords: ["percent change", "daily change", "performance"],
  description: "Percent change of the close versus the previous day's / week's / month's close, or versus N bars ago.",
  placement: { default: "pane", allowed: ["pane"] },
  scaleGroup: "pct-change",
  params: [
    {
      key: "mode", label: "Compare with", type: "select", default: "day", inLabel: true,
      options: [{ value: "day", label: "Previous day close" }, { value: "week", label: "Previous week close" }, { value: "month", label: "Previous month close" }, { value: "bars", label: "N bars ago" }],
    },
    { ...length(1, "N bars (for 'N bars ago')"), inLabel: false },
  ],
  outputs: [{ key: "pct", label: "% change", plot: "histogram", color: C.green, palette: [{ key: "neg", label: "Negative", color: C.red }], format: "percent" }],
  levels: [{ key: "zero", label: "Zero line", value: () => 0, color: C.grey }],
  warmup: (p) => (p.mode === "bars" ? int(p, "length") + 1 : 2),
  init: (p) => ({ h: historyNew(int(p, "length")), period: NaN, ref: NaN, lastClose: NaN }),
  next(s, bar, w, p) {
    let ref: number;
    if (p.mode === "bars") {
      historyPush(s.h, bar.close);
      ref = historyAgo(s.h, int(p, "length"));
    } else {
      const id = periodId(bar.time, p.mode as PeriodUnit);
      if (id !== s.period) {
        // The previous period's final close becomes the reference for this period.
        s.ref = s.period === s.period ? s.lastClose : NaN;
        s.period = id;
      }
      ref = s.ref;
      if (isNum(bar.close)) s.lastClose = bar.close;
    }
    const v = 100 * safeDiv(bar.close - ref, ref);
    w.set(0, v);
    if (isNum(v)) w.color(0, v >= 0 ? 0 : 1);
  },
});

export const priceChannel = defineIndicator<{ h: Window; l: Window }>({
  id: "price-channel",
  name: "Price Channel",
  shortName: "PC",
  category: "statistical",
  keywords: ["price channel", "breakout"],
  description: "Highest high and lowest low of the N bars BEFORE the current one, so a close outside the channel is a breakout.",
  placement: { default: "overlay", allowed: ["overlay"] },
  scaleGroup: "price",
  params: [length(20)],
  outputs: [
    { key: "upper", label: "Upper", plot: "line", color: C.red, format: "price" },
    { key: "mid", label: "Middle", plot: "line", color: C.grey, hidden: true, format: "price" },
    { key: "lower", label: "Lower", plot: "line", color: C.green, format: "price" },
  ],
  warmup: (p) => int(p, "length") + 1,
  init: (p) => ({ h: windowNew(int(p, "length")), l: windowNew(int(p, "length")) }),
  next(s, bar, w) {
    // Channel from previous bars only: read before adding the current bar.
    const hi = windowMax(s.h), lo = windowMin(s.l);
    w.set(0, hi);
    w.set(1, (hi + lo) / 2);
    w.set(2, lo);
    windowPush(s.h, bar.high);
    windowPush(s.l, bar.low);
  },
});

export const STATISTICAL: IndicatorDefinition[] = [
  zScore, linRegSlope, correlation, beta, standardError, historicalRange, percentChange, priceChannel,
] as IndicatorDefinition[];
