import { describe, expect, it } from "vitest";
import { candles, internal, of, path, run } from "./helpers";

/** Price Action SRS §24.2–24.3: swings, classification, BOS and CHoCH. */

describe("swing highs and lows", () => {
  it("confirms a swing only after three completed candles on its right", () => {
    // Up for 5 candles to 110, then down. The swing candle is #4 (index 4).
    const rows = path([100, 110, 105], 5);
    const e3 = run(candles(rows.slice(0, 8))); // swing + 3 right candles
    const e2 = run(candles(rows.slice(0, 7))); // swing + 2 right candles
    const hi = (e: ReturnType<typeof run>) => of(e, "swing", (o) => internal(o) && o.meta.side === "high");
    expect(hi(e3)).toHaveLength(1);
    expect(hi(e3)[0]).toMatchObject({ createdIndex: 4, confirmedIndex: 7, price: 110.05, status: "confirmed" });
    expect(hi(e2)).toHaveLength(0);
    // ...but it is reported as a developing candidate.
    expect(e2.developing.some((o) => o.status === "candidate" && o.createdIndex === 4)).toBe(true);
  });

  it("picks the earliest candle when adjacent candles share the same high (tie-break policy)", () => {
    const rows: [number, number, number, number][] = [
      [100, 101, 99, 100.5], [100.5, 102, 100, 101.5], [101.5, 103, 101, 102.5],
      [102.5, 105, 102, 104], [104, 105, 103, 104.5], // equal highs at index 3 and 4
      [104.5, 104.6, 102, 103], [103, 103.5, 101, 102], [102, 102.5, 100, 101], [101, 101.5, 99, 100],
    ];
    const highs = of(run(candles(rows)), "swing", (o) => internal(o) && o.meta.side === "high");
    expect(highs.map((h) => h.createdIndex)).toEqual([3]);
  });

  it("classifies higher highs, lower highs, higher lows, lower lows and equal highs", () => {
    const e = run(candles(path([100, 110, 105, 115, 108, 112, 101, 115.03, 100], 5)));
    const hs = of(e, "swing", (o) => internal(o) && o.meta.side === "high").map((o) => o.type);
    const ls = of(e, "swing", (o) => internal(o) && o.meta.side === "low").map((o) => o.type);
    // Each swing is compared with the previous swing of the same side (115.03 vs the 112 lower high).
    expect(hs).toEqual(["H", "HH", "LH", "HH"]);
    expect(ls).toEqual(["L", "HL", "LL"]);
    // 115.03 vs 115 is within 0.05%: equal high.
    const e2 = run(candles(path([100, 110, 105, 115, 108, 115.03, 100], 5)));
    expect(of(e2, "swing", (o) => internal(o) && o.meta.side === "high").map((o) => o.type)).toEqual(["H", "HH", "EQH"]);
  });
});

describe("break of structure and change of character", () => {
  // H 110, L 105, HH 115, HL 108 -> bullish structure; then a close above 115 is a bullish BOS.
  const bullish = path([100, 110, 105, 115, 108, 120], 5);

  it("a close above the last swing high in bullish structure is a bullish BOS", () => {
    const e = run(candles(bullish));
    const bos = of(e, "bos", internal);
    expect(bos).toHaveLength(1);
    expect(bos[0]).toMatchObject({ direction: "bullish", price: 115.05 });
    expect(bos[0].meta.breakoutPrice).toBeGreaterThan(115.05);
    expect(of(e, "choch", internal)).toHaveLength(0);
  });

  it("a wick above the level without a close above it is not a BOS", () => {
    const rows = path([100, 110, 105, 115, 108], 5);
    const last = rows[rows.length - 1][3];
    rows.push([last, 116, last - 0.1, 114.9], [114.9, 115, 113, 113.5], [113.5, 114, 112, 112.5]);
    expect(of(run(candles(rows)), "bos", internal)).toHaveLength(0);
  });

  it("repeated closes above a broken level create only one BOS", () => {
    const rows = [...bullish];
    let c = rows[rows.length - 1][3];
    for (let k = 0; k < 4; k++) { rows.push([c, c + 0.6, c - 0.5, c + 0.1]); c += 0.1; }
    expect(of(run(candles(rows)), "bos", (o) => internal(o) && o.price === 115.05)).toHaveLength(1);
  });

  it("a close below the protected higher low in bullish structure is a bearish CHoCH, not a BOS", () => {
    // ... after the BOS, a new HL at 113 forms; then price closes below it.
    const e = run(candles(path([100, 110, 105, 115, 108, 120, 113, 125, 104], 5)));
    const choch = of(e, "choch", internal);
    expect(choch.length).toBeGreaterThanOrEqual(1);
    expect(choch[0]).toMatchObject({ direction: "bearish" });
    // The same break never produces both events.
    const levels = choch.map((c) => c.meta.brokenSwingId);
    expect(of(e, "bos", internal).some((b) => levels.includes(b.meta.brokenSwingId))).toBe(false);
  });

  it("a breakout with no established structure produces neither BOS nor CHoCH", () => {
    // Only one swing high exists before price breaks above it.
    const e = run(candles(path([100, 110, 105, 120], 5)));
    expect(of(e, "bos")).toHaveLength(0);
    expect(of(e, "choch")).toHaveLength(0);
    // ...but the structure becomes bullish.
    expect(of(e, "structure", (o) => o.type === "internal" && o.status === "active")[0]?.meta.state).toBe("bullish");
  });

  it("keeps the history of structure transitions", () => {
    const e = run(candles(path([100, 110, 105, 115, 108, 120, 113, 125, 104], 5)));
    const states = of(e, "structure", (o) => o.type === "internal").map((o) => o.meta.state);
    expect(states[0]).toBe("bullish");
    expect(states).toContain("bearish");
    expect(of(e, "structure", (o) => o.type === "internal" && o.status === "active")).toHaveLength(1);
  });
});
