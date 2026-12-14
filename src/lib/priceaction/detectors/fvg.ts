import { above, defineDetector, emit, live, transition } from "../detector";

/**
 * Fair value gaps (Price Action SRS §9). Candles 1, 2, 3 are consecutive; the gap is confirmed when
 * candle 3 closes (never earlier, SRS §19.2).
 *
 *   Bullish: high(1) < low(3)   zone = [high(1), low(3)]
 *   Bearish: low(1) > high(3)   zone = [high(3), low(1)]
 *
 * "<" is tick-aware: the gap must be more than half a tick. Three candles separated by missing data
 * (a weekend, an outage) never form a gap: the "gap" would be fabricated by the missing candles
 * (SRS §3.2-5).
 *
 * MITIGATION (SRS §9.5–9.6), on later completed candles: how deep price has travelled into the zone
 * from the side it left (down into a bullish gap, up into a bearish one), as a fraction 0..1:
 *   0 = unmitigated (status active), between = partially mitigated, >= 100% = fully mitigated.
 * Fully mitigated gaps stop extending on the chart but stay in the history. The deepest fill so far is
 * kept in meta.filled.
 */

export const fvg = defineDetector<Record<string, never>>({
  id: "fvg",
  name: "Fair value gaps",
  init: () => ({}),
  onBar(_s, bar, c) {
    // Mitigation of existing gaps (only candles after the one that confirmed them).
    for (const g of live(c, "fvg")) {
      if (g.confirmedIndex >= bar.index) continue;
      const size = g.upper! - g.lower!;
      const depth = g.direction === "bullish" ? (g.upper! - bar.low) / size : (bar.high - g.lower!) / size;
      if (depth <= 0) continue;
      const filled = Math.min(1, Math.max(Number(g.meta.filled) || 0, depth));
      g.meta.filled = Math.round(filled * 10000) / 10000;
      if (filled >= c.cfg.fvg.fullMitigation) transition(c, g, "mitigated", bar);
      else transition(c, g, "partially-mitigated", bar);
    }

    // A new gap ending on this candle.
    const c1 = c.recent(2), c2 = c.recent(1);
    if (!c1 || !c2 || c2.gapBefore || bar.gapBefore) return;
    const make = (dir: "bullish" | "bearish", lower: number, upper: number) =>
      emit(c, {
        id: `fvg:${dir}:${c1.time}`,
        kind: "fvg",
        type: dir === "bullish" ? "Bullish FVG" : "Bearish FVG",
        direction: dir,
        created: c1,
        confirmed: bar,
        price: (upper + lower) / 2,
        upper,
        lower,
        sources: [c1, c2, bar],
        status: "active",
        meta: { midpoint: (upper + lower) / 2, size: upper - lower, filled: 0 },
      });
    if (above(bar.low, c1.high, c.tick)) make("bullish", c1.high, bar.low);
    else if (above(c1.low, bar.high, c.tick)) make("bearish", bar.high, c1.low);
  },
});
