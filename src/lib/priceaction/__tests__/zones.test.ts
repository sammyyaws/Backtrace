import { describe, expect, it } from "vitest";
import { candles, internal, of, path, run, T0, H } from "./helpers";

/** Price Action SRS §24.4–24.6 and §11–12: liquidity, FVG, order blocks, supply/demand, S/R. */

type Row = [number, number, number, number];
const flat = (n: number, p = 100): Row[] => Array.from({ length: n }, () => [p, p + 0.2, p - 0.2, p] as Row);

describe("liquidity", () => {
  it("groups two swing highs within 0.05% into equal highs (EQH)", () => {
    const e = run(candles(path([100, 110, 104, 110.03, 104], 5)));
    const eqh = of(e, "liquidity", (o) => o.type === "EQH");
    expect(eqh).toHaveLength(1);
    expect(eqh[0].meta.contributors).toBe(2);
    expect(eqh[0].price).toBeCloseTo(110.08, 6); // the higher of the two highs
  });

  it("groups equal lows (EQL)", () => {
    const e = run(candles(path([110, 100, 106, 100.03, 106], 5)));
    expect(of(e, "liquidity", (o) => o.type === "EQL")).toHaveLength(1);
  });

  it("a wick above buy-side liquidity that closes back below is a bearish sweep, once", () => {
    const rows = path([100, 110, 104], 5);
    rows.push([104, 110.4, 103.9, 108], [108, 110.6, 107, 108.5]); // two wicks above 110.05
    const e = run(candles(rows));
    const pool = of(e, "liquidity", (o) => o.type === "BSL")[0];
    expect(pool.status).toBe("swept");
    const sweeps = of(e, "sweep");
    expect(sweeps).toHaveLength(1);
    expect(sweeps[0]).toMatchObject({ direction: "bearish", price: 110.05 });
    expect(sweeps[0].meta.sweepPrice).toBe(110.4);
  });

  it("a wick below sell-side liquidity that closes back above is a bullish sweep", () => {
    const rows = path([110, 100, 106], 5);
    rows.push([106, 106.5, 99.5, 102]);
    const e = run(candles(rows));
    expect(of(e, "sweep")[0]).toMatchObject({ direction: "bullish" });
  });

  it("closing beyond the level takes the liquidity without a sweep event", () => {
    const rows = path([100, 110, 104], 5);
    rows.push([104, 112, 103.9, 111.5]);
    const e = run(candles(rows));
    expect(of(e, "liquidity", (o) => o.type === "BSL")[0].status).toBe("broken");
    expect(of(e, "sweep")).toHaveLength(0);
  });
});

describe("fair value gaps", () => {
  // Candle 2's low (100.1) stays below the flat candles' high, so only one gap forms (candles 3-5).
  const gapUp: Row[] = [...flat(3), [100, 100.5, 99.8, 100.4], [100.4, 103, 100.1, 102.8], [102.8, 103.5, 101.2, 103.2]];

  it("detects a bullish FVG between candle 1's high and candle 3's low", () => {
    const g = of(run(candles(gapUp)), "fvg");
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ direction: "bullish", lower: 100.5, upper: 101.2, status: "active", createdIndex: 3, confirmedIndex: 5 });
    expect(g[0].meta.midpoint).toBeCloseTo(100.85);
  });

  it("detects a bearish FVG", () => {
    const rows: Row[] = [...flat(3), [100, 100.2, 99.5, 99.6], [99.6, 99.9, 97, 97.2], [97.2, 98.8, 96.8, 97]];
    expect(of(run(candles(rows)), "fvg")[0]).toMatchObject({ direction: "bearish", lower: 98.8, upper: 99.5 });
  });

  it("no gap when the wicks overlap", () => {
    const rows: Row[] = [...flat(3), [100, 100.5, 99.8, 100.4], [100.4, 103, 100.1, 102.8], [102.8, 103.5, 100.4, 103.2]];
    expect(of(run(candles(rows)), "fvg")).toHaveLength(0);
  });

  it("no gap across missing candles", () => {
    const rows = candles(gapUp);
    rows[5] = { ...rows[5], time: rows[5].time + 10 * H }; // candle 3 arrives after a hole in the data
    expect(of(run(rows), "fvg")).toHaveLength(0);
  });

  it("tracks partial and full mitigation and keeps the gap in history", () => {
    const partial = run(candles([...gapUp, [103.2, 103.4, 100.85, 101]]));
    expect(of(partial, "fvg")[0]).toMatchObject({ status: "partially-mitigated" });
    expect(of(partial, "fvg")[0].meta.filled).toBeCloseTo(0.5, 3);
    const full = run(candles([...gapUp, [103.2, 103.4, 100.85, 101], [101, 101.1, 100.3, 100.6], [100.6, 100.7, 100.2, 100.3]]));
    const g = of(full, "fvg")[0];
    expect(g.status).toBe("mitigated");
    expect(g.history.map((h) => h.status)).toEqual(["active", "partially-mitigated", "mitigated"]);
    expect(g.endIndex).toBe(7);
  });
});

describe("order blocks", () => {
  // Bullish structure, a pullback ending with a bearish candle, then a strong breakout above 115.
  const base = path([100, 110, 105, 115, 108], 5);
  const bear = (o: number): Row => [o, o + 0.1, o - 1.2, o - 1];
  function scenario(breakout: Row[]) {
    const rows = [...base];
    const c = rows[rows.length - 1][3];
    rows.push(bear(c), ...breakout);
    return rows;
  }

  it("the last bearish candle before a displacement that breaks structure is a bullish order block", () => {
    const rows = scenario([[107, 117, 106.9, 116.8], [116.8, 117.5, 116, 117]]);
    const ob = of(run(candles(rows)), "orderblock");
    expect(ob).toHaveLength(1);
    expect(ob[0]).toMatchObject({ direction: "bullish", upper: 108.1, lower: 106.8, status: "active" });
    expect(String(ob[0].meta.bosId)).toMatch(/^bos:/);
  });

  it("no order block without enough displacement", () => {
    // The pullback stops just under 115 and the breakout closes only 1.6 above the bearish candle's
    // high, less than 1.5 average ranges (about 1.8 here).
    const rows = path([100, 110, 105, 115, 113.5], 5);
    rows.push([113.5, 113.6, 112.3, 112.5], [112.5, 115.4, 112.4, 115.2]);
    const e = run(candles(rows));
    expect(of(e, "bos", internal).length).toBe(1);
    expect(of(e, "orderblock")).toHaveLength(0);
  });

  it("no order block without a structural break", () => {
    const rows = scenario([[107, 114, 106.9, 113.8]]); // strong move, but stays below 115
    expect(of(run(candles(rows)), "orderblock")).toHaveLength(0);
  });

  it("is tested, mitigated and invalidated by later candles", () => {
    const rows = scenario([[107, 117, 106.9, 116.8], [116.8, 117.5, 116, 117]]);
    const touch = run(candles([...rows, [117, 117.2, 108, 110]]));
    expect(of(touch, "orderblock")[0].status).toBe("tested");
    const mitigated = run(candles([...rows, [117, 117.2, 106.7, 107.5]]));
    expect(of(mitigated, "orderblock")[0].status).toBe("mitigated");
    const invalid = run(candles([...rows, [117, 117.2, 105, 105.5]]));
    expect(of(invalid, "orderblock")[0].status).toBe("invalidated");
  });
});

describe("supply and demand zones", () => {
  it("a tight base followed by a strong bullish departure creates a demand zone", () => {
    const rows: Row[] = [...flat(16), [100, 100.15, 99.9, 100.05], [100.05, 100.2, 99.95, 100.1], [100.1, 102, 100.05, 101.9]];
    const z = of(run(candles(rows)), "zone");
    expect(z).toHaveLength(1);
    // The two small candles are the base (the flat candles before them are too wide to count).
    expect(z[0]).toMatchObject({ type: "Demand", direction: "bullish", lower: 99.9, upper: 100.2 });
    expect(z[0].meta.baseCandles).toBe(2);
  });

  it("a weak departure creates nothing", () => {
    const rows: Row[] = [...flat(16), [100, 100.15, 99.9, 100.05], [100.05, 100.3, 99.95, 100.25]];
    expect(of(run(candles(rows)), "zone")).toHaveLength(0);
  });
});

describe("support and resistance", () => {
  it("two swing lows within 0.1% form a support level", () => {
    const e = run(candles(path([110, 100, 106, 100.05, 108], 5)));
    const s = of(e, "sr", (o) => o.meta.level === "support");
    expect(s).toHaveLength(1);
    expect(s[0].meta.swings).toBe(2);
    expect(s[0].price).toBeCloseTo(99.975, 6);
  });

  it("a close through support breaks it, and a retest from below flips it to resistance", () => {
    const rows = path([110, 100, 106, 100.05, 108, 98, 99.98, 97], 5);
    const e = run(candles(rows));
    const sup = of(e, "sr", (o) => o.meta.level === "support")[0];
    expect(sup.status).toBe("broken");
    const flipped = of(e, "sr", (o) => o.meta.flippedFrom === sup.id);
    expect(flipped).toHaveLength(1);
    expect(flipped[0].meta.level).toBe("resistance");
  });
});

it("helpers start on a Monday at midnight UTC", () => {
  expect(new Date(T0 * 1000).toISOString()).toBe("2024-01-01T00:00:00.000Z");
});
