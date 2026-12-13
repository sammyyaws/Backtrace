import { describe, expect, it } from "vitest";
import {
  BUILT_IN_INDICATORS, IndicatorCalculator, defaultParams, getIndicator, indicatorLabel, listIndicators, registerIndicator,
  searchIndicators, toMarketSeries, type CandleLike, type IndicatorDefinition, type MarketSeries,
} from "./index";

/**
 * Engine behaviour for EVERY registered indicator (Indicator Engine SRS §22):
 * incremental updates, live last-bar updates, corrected history, replay forward/back/reset,
 * no future data leaking into past values, determinism, odd data, and error isolation.
 */

/** Deterministic pseudo-random candles (mulberry32), hourly from a UTC midnight. */
function candles(n: number, seed = 7, start = 1704067200): CandleLike[] {
  let a = seed;
  const rnd = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out: CandleLike[] = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const open = price;
    price *= 1 + (rnd() - 0.5) * 0.03;
    const close = price;
    out.push({ time: start + i * 3600, open, high: Math.max(open, close) * (1 + rnd() * 0.01), low: Math.min(open, close) * (1 - rnd() * 0.01), close, volume: 100 + rnd() * 900 });
  }
  return out;
}

const ctx = { intervalSec: 3600 };
const withCompare = (c: CandleLike[]): MarketSeries => toMarketSeries(c, Float64Array.from(c, (x, i) => x.close * (1 + Math.sin(i / 7) * 0.02)));

function fresh(def: IndicatorDefinition, data: MarketSeries, every = 64) {
  const calc = new IndicatorCalculator(def, defaultParams(def), { checkpointEvery: every });
  calc.update(data, ctx);
  return calc;
}

/** Same values (NaN equals NaN) for bars [0, upTo). */
function expectSameValues(a: IndicatorCalculator, b: IndicatorCalculator, upTo: number, label: string) {
  for (let k = 0; k < a.def.outputs.length; k++) {
    const x = a.result.values[k], y = b.result.values[k];
    for (let i = 0; i < upTo; i++) {
      const same = x[i] === y[i] || (x[i] !== x[i] && y[i] !== y[i]) || Math.abs(x[i] - y[i]) <= 1e-9 * Math.max(1, Math.abs(y[i]));
      if (!same) throw new Error(`${label}: ${a.def.id}.${a.def.outputs[k].key} bar ${i}: ${x[i]} vs ${y[i]}`);
    }
  }
}

const N = 500;
const base = candles(N);
const full = withCompare(base);

describe("registry", () => {
  it("has every indicator from the spec", () => {
    expect(BUILT_IN_INDICATORS.length).toBe(65);
    const counts: Record<string, number> = {};
    for (const d of listIndicators()) counts[d.category] = (counts[d.category] ?? 0) + 1;
    expect(counts).toEqual({ trend: 19, momentum: 12, volatility: 9, volume: 12, pivots: 5, statistical: 8 });
  });
  it("rejects duplicate ids", () => {
    expect(() => registerIndicator(getIndicator("sma")!)).toThrow(/twice/);
  });
  it("searches by partial name and keywords", () => {
    expect(searchIndicators("bolli").map((d) => d.id)).toContain("bb");
    expect(searchIndicators("overbought").map((d) => d.id)).toContain("rsi");
    expect(searchIndicators("mov av").map((d) => d.id)).toContain("sma");
  });
  it("labels instances with their parameters", () => {
    const ema = getIndicator("ema")!;
    expect(indicatorLabel(ema, { ...defaultParams(ema), length: 50 })).toBe("EMA 50 close");
  });
});

describe.each(BUILT_IN_INDICATORS.map((d) => [d.id, d] as const))("%s", (_id, def) => {
  const reference = fresh(def, full);

  it("calculates without errors and produces values", () => {
    expect(reference.error).toBeNull();
    expect(reference.result.length).toBe(N);
    const any = reference.result.values.some((v) => Array.from(v.subarray(0, N)).some((x) => Number.isFinite(x)));
    expect(any).toBe(true);
    for (const v of reference.result.values) for (let i = 0; i < N; i++) expect(Number.isFinite(v[i]) || Number.isNaN(v[i])).toBe(true);
  });

  it("appending candles gives the same result as recalculating", () => {
    const calc = new IndicatorCalculator(def, defaultParams(def), { checkpointEvery: 64 });
    calc.update(withCompare(base.slice(0, N - 37)), ctx);
    expect(calc.update(full, ctx).mode).toBe("append");
    expectSameValues(calc, reference, N, "append");
  });

  it("an updated last candle only redoes that bar and matches a full calculation", () => {
    const live = base.map((c) => ({ ...c }));
    live[N - 1] = { ...live[N - 1], close: live[N - 1].close * 1.01, high: live[N - 1].high * 1.02 };
    const calc = fresh(def, full);
    const stats = calc.update(withCompare(live), ctx);
    expect(stats.mode).toBe("update-last");
    expect(stats.processed).toBe(1);
    expectSameValues(calc, fresh(def, withCompare(live)), N, "update-last");
  });

  it("a corrected older candle recalculates from the checkpoint before it", () => {
    const fixed = base.map((c) => ({ ...c }));
    fixed[200] = { ...fixed[200], close: fixed[200].close * 0.97, low: fixed[200].low * 0.96 };
    const calc = fresh(def, full);
    const stats = calc.update(withCompare(fixed), ctx);
    expect(stats.mode).toBe("from-checkpoint");
    expect(stats.from).toBe(192); // checkpoint every 64 bars: 192 <= 200
    expectSameValues(calc, fresh(def, withCompare(fixed)), N, "corrected history");
  });

  it("never uses future candles: values for early bars equal a run on truncated data", () => {
    for (const cut of [1, 30, 250]) {
      const short = fresh(def, withCompare(base.slice(0, cut)));
      expectSameValues(short, reference, cut, `prefix ${cut}`);
    }
  });

  it("replay: seek back, forward and reset restore exactly the right values", () => {
    const calc = fresh(def, full, 50);
    calc.seek(120);
    expect(calc.position).toBe(120);
    expectSameValues(calc, reference, 120, "seek back");
    // Nothing after the replay position is visible.
    for (const v of calc.result.values) expect(Number.isNaN(v[120]) && Number.isNaN(v[N - 1])).toBe(true);
    calc.seek(333);
    expectSameValues(calc, reference, 333, "seek forward");
    calc.seek(0);
    expect(calc.position).toBe(0);
    calc.seek(N);
    expectSameValues(calc, reference, N, "replay to end");
    calc.reset();
    expectSameValues(calc, reference, N, "reset");
  });

  it("is deterministic", () => {
    expectSameValues(fresh(def, full), reference, N, "determinism");
  });

  it("survives flat prices, zero volume, missing values and tiny datasets", () => {
    const flat = base.map((c) => ({ ...c, open: 100, high: 100, low: 100, close: 100, volume: 0 }));
    const holes = base.map((c, i) => (i % 37 === 5 ? { ...c, close: NaN, volume: undefined } : i % 53 === 0 ? { ...c, high: Infinity } : c));
    for (const data of [flat, holes, base.slice(0, 1), [], base.slice(0, 3)]) {
      const calc = fresh(def, withCompare(data as CandleLike[]));
      expect(calc.error).toBeNull();
      for (const v of calc.result.values) for (let i = 0; i < calc.result.length; i++) expect(Number.isFinite(v[i]) || Number.isNaN(v[i])).toBe(true);
    }
  });
});

describe("isolation and errors", () => {
  it("instances of one indicator keep separate state and settings", () => {
    const ema = getIndicator("ema")!;
    const a = new IndicatorCalculator(ema, { ...defaultParams(ema), length: 20 });
    const b = new IndicatorCalculator(ema, { ...defaultParams(ema), length: 50 });
    a.update(full, ctx);
    b.update(full, ctx);
    const a2 = new IndicatorCalculator(ema, { ...defaultParams(ema), length: 20 });
    a2.update(full, ctx);
    expectSameValues(a, a2, N, "a unaffected by b");
    expect(a.result.values[0][N - 1]).not.toBe(b.result.values[0][N - 1]);
  });

  it("a failing indicator records the error, draws nothing, and recovers on the next update", () => {
    let explode = true;
    const broken: IndicatorDefinition<{ n: number }> = {
      ...(getIndicator("sma") as IndicatorDefinition<never>),
      id: "test-broken",
      init: () => ({ n: 0 }),
      next(s, _bar, w) {
        if (explode && ++s.n === 10) throw new Error("boom");
        w.set(0, 1);
      },
    };
    const calc = new IndicatorCalculator(broken, {});
    calc.update(full, ctx);
    expect(calc.error).toMatchObject({ message: "boom", atBar: 9 });
    expect(Array.from(calc.result.values[0].subarray(0, N)).every(Number.isNaN)).toBe(true);
    explode = false;
    calc.update(full, ctx);
    expect(calc.error).toBeNull();
    expect(calc.result.values[0][N - 1]).toBe(1);
  });

  it("marks the open candle as provisional", () => {
    const calc = fresh(getIndicator("ema")!, full);
    calc.lastBarOpen = true;
    expect(calc.result.confirmedLength).toBe(N - 1);
    calc.lastBarOpen = false;
    expect(calc.result.confirmedLength).toBe(N);
  });

  it("a new timeframe recalculates from scratch", () => {
    const calc = fresh(getIndicator("ema")!, full);
    expect(calc.update(full, { intervalSec: 60 }).mode).toBe("full");
  });
});
