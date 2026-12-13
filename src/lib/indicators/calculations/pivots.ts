import { isNum } from "../core/primitives";
import { autoPivotPeriod, periodId, type PeriodUnit } from "../core/periods";
import type { IndicatorDefinition, OutputDef, SelectParam } from "../core/types";
import { C, defineIndicator } from "./common";

/**
 * Support / resistance pivot points (Indicator Engine SRS §2.5).
 *
 * Each period's levels come from the PREVIOUS completed period's open/high/low/close, so they are
 * fixed for the whole period and never use future data. Every period is drawn as its own segment.
 *
 * A period we only saw part of (the first loaded period usually starts mid-way) is not used to
 * compute levels: they would be based on an incomplete high/low and look real while being wrong.
 */

interface Hloc { open: number; high: number; low: number; close: number }
/** Level formulas: previous period's OHLC + this period's open -> one value per output. */
type Formula = (prev: Hloc, currentOpen: number) => number[];

const PERIOD: SelectParam = {
  key: "period",
  label: "Pivots timeframe",
  type: "select",
  default: "auto",
  options: [
    { value: "auto", label: "Auto" },
    { value: "day", label: "Daily" },
    { value: "week", label: "Weekly" },
    { value: "month", label: "Monthly" },
    { value: "year", label: "Yearly" },
  ],
  inLabel: true,
};

const levelOutput = (key: string, color: string): OutputDef => ({ key, label: key, plot: "line", color, segmented: true, noAutoscale: true, format: "price" });

interface PivotState { period: number; cur: Hloc; curComplete: boolean; levels: number[] }

function pivotIndicator(id: string, name: string, shortName: string, description: string, keys: string[], formula: Formula): IndicatorDefinition<PivotState> {
  const colorFor = (k: string) => (k === "P" ? C.amber : k.startsWith("R") ? C.red : C.green);
  return defineIndicator<PivotState>({
    id,
    name,
    shortName,
    category: "pivots",
    keywords: ["pivot", "support", "resistance", "levels", shortName.toLowerCase()],
    description,
    placement: { default: "overlay", allowed: ["overlay"] },
    scaleGroup: "price",
    params: [PERIOD],
    outputs: keys.map((k) => levelOutput(k, colorFor(k))),
    warmup: () => 2,
    init: () => ({ period: NaN, cur: { open: NaN, high: NaN, low: NaN, close: NaN }, curComplete: false, levels: keys.map(() => NaN) }),
    next(s, bar, w, p, ctx) {
      const unit: PeriodUnit = p.period === "auto" ? autoPivotPeriod(ctx.intervalSec) : (p.period as PeriodUnit);
      const id = periodId(bar.time, unit);
      if (id !== s.period) {
        const firstEver = s.period !== s.period; // NaN: this is the first bar we've seen
        // Levels for the new period come from the one that just ended, if we saw all of it.
        s.levels = !firstEver && s.curComplete && isNum(s.cur.high) ? formula(s.cur, bar.open) : keys.map(() => NaN);
        // Did this period start at this bar? For the first loaded bar we check the bar before it.
        s.curComplete = !firstEver || periodId(bar.time - ctx.intervalSec, unit) !== id;
        s.period = id;
        s.cur = { open: bar.open, high: bar.high, low: bar.low, close: bar.close };
        for (let k = 0; k < keys.length; k++) w.breakAt(k);
      } else {
        if (bar.high > s.cur.high || !isNum(s.cur.high)) s.cur.high = bar.high;
        if (bar.low < s.cur.low || !isNum(s.cur.low)) s.cur.low = bar.low;
        if (isNum(bar.close)) s.cur.close = bar.close;
      }
      for (let k = 0; k < keys.length; k++) w.set(k, s.levels[k]);
    },
  });
}

export const standardPivots = pivotIndicator(
  "pivots-standard", "Pivot Points Standard", "Pivots", "Classic floor-trader pivots: P = (H + L + C) / 3 with three resistance and support levels.",
  ["P", "R1", "S1", "R2", "S2", "R3", "S3"],
  ({ high: H, low: L, close: Cl }) => {
    const P = (H + L + Cl) / 3;
    return [P, 2 * P - L, 2 * P - H, P + (H - L), P - (H - L), 2 * P + (H - 2 * L), 2 * P - (2 * H - L)];
  },
);

export const fibonacciPivots = pivotIndicator(
  "pivots-fibonacci", "Fibonacci Pivot Points", "Fib Pivots", "P = (H + L + C) / 3, with levels at 38.2%, 61.8% and 100% of the previous range.",
  ["P", "R1", "S1", "R2", "S2", "R3", "S3"],
  ({ high: H, low: L, close: Cl }) => {
    const P = (H + L + Cl) / 3, r = H - L;
    return [P, P + 0.382 * r, P - 0.382 * r, P + 0.618 * r, P - 0.618 * r, P + r, P - r];
  },
);

export const camarillaPivots = pivotIndicator(
  "pivots-camarilla", "Camarilla Pivot Points", "Camarilla", "Tight levels around the previous close: C ± 1.1 × range / 12, 6, 4 and 2.",
  ["P", "R1", "S1", "R2", "S2", "R3", "S3", "R4", "S4"],
  ({ high: H, low: L, close: Cl }) => {
    const P = (H + L + Cl) / 3, r = (H - L) * 1.1;
    return [P, Cl + r / 12, Cl - r / 12, Cl + r / 6, Cl - r / 6, Cl + r / 4, Cl - r / 4, Cl + r / 2, Cl - r / 2];
  },
);

export const woodiePivots = pivotIndicator(
  "pivots-woodie", "Woodie's Pivot Points", "Woodie", "P = (H + L + 2 × current open) / 4: weighs the new period's open more heavily.",
  ["P", "R1", "S1", "R2", "S2", "R3", "S3"],
  ({ high: H, low: L }, O) => {
    const P = (H + L + 2 * O) / 4;
    return [P, 2 * P - L, 2 * P - H, P + H - L, P - H + L, H + 2 * (P - L), L - 2 * (H - P)];
  },
);

export const demarkPivots = pivotIndicator(
  "pivots-demark", "DeMark Pivot Points", "DeMark", "Levels from X, which depends on whether the previous period closed up, down or flat.",
  ["P", "R1", "S1"],
  ({ open: O, high: H, low: L, close: Cl }) => {
    const X = Cl < O ? H + 2 * L + Cl : Cl > O ? 2 * H + L + Cl : H + L + 2 * Cl;
    return [X / 4, X / 2 - L, X / 2 - H];
  },
);

export const PIVOTS: IndicatorDefinition[] = [standardPivots, fibonacciPivots, camarillaPivots, woodiePivots, demarkPivots] as IndicatorDefinition[];
