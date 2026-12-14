import { below, above, defineDetector, emit, live, transition, type StepContext } from "../detector";
import type { PABar, PAObject } from "../types";

/**
 * Order blocks (Price Action SRS §10) and supply/demand zones (SRS §11). Both are zones whose status
 * follows the same rules, so they share the tracking code at the bottom.
 */

/* ------------------------------------------------------------------------------------------------
 * Zone status tracking (SRS §10.6–10.7, §11.5)
 * --------------------------------------------------------------------------------------------- */

/**
 * On each completed candle after a zone is confirmed (demand / bullish OB shown; supply mirrors):
 *   - a CLOSE below the lower boundary invalidates it;
 *   - otherwise, how deep the low reached into the zone from the top, as a fraction:
 *       > 0                    -> tested
 *       >= partial (50%)       -> partially mitigated
 *       >= 100% (wick to the far side, no close beyond) -> fully mitigated
 * Status only moves forward; a fully mitigated zone can still be invalidated by a later close.
 */
function track(c: StepContext, z: PAObject, bar: PABar, partial: number) {
  if (z.confirmedIndex >= bar.index) return;
  const bull = z.direction === "bullish";
  if (bull ? below(bar.close, z.lower!, c.tick) : above(bar.close, z.upper!, c.tick)) {
    transition(c, z, "invalidated", bar);
    z.meta.invalidatedTime = bar.time;
    return;
  }
  const size = z.upper! - z.lower!;
  const depth = size > 0 ? (bull ? (z.upper! - bar.low) / size : (bar.high - z.lower!) / size) : 0;
  if (depth <= 0) return;
  const deepest = Math.max(Number(z.meta.penetration) || 0, Math.min(1, depth));
  z.meta.penetration = Math.round(deepest * 10000) / 10000;
  const target = deepest >= 1 ? "mitigated" : deepest >= partial ? "partially-mitigated" : "tested";
  const rank = { active: 0, tested: 1, "partially-mitigated": 2, mitigated: 3, invalidated: 4 } as Record<string, number>;
  if ((rank[target] ?? 0) > (rank[z.status] ?? 0)) transition(c, z, target, bar);
}

/* ------------------------------------------------------------------------------------------------
 * Order blocks
 * --------------------------------------------------------------------------------------------- */

/**
 * BULLISH ORDER BLOCK (SRS §10.2): when a bullish BOS is confirmed on candle b, look back from b-1
 * (at most `lookback` candles, and not before the broken swing) for the LAST bearish candle
 * (close < open). That candle is the order block, zone = its full high–low range (SRS §10.5).
 * The displacement qualifies when the breakout close is at least `minDisplacement` average ranges
 * above the order block's high. No bearish candle, or too little displacement -> no order block.
 * Bearish order blocks mirror this (last bullish candle before a bearish BOS).
 * Only BOS (not CHoCH) creates order blocks, as specified. Both internal and external BOS can; one
 * candle gives at most one order block.
 */
export const orderBlocks = defineDetector<{ rejected: number }>({
  id: "orderblocks",
  name: "Order blocks",
  init: () => ({ rejected: 0 }),
  onBar(s, bar, c) {
    for (const z of live(c, "orderblock")) track(c, z, bar, c.cfg.orderBlocks.partialMitigation);

    for (const brk of c.bus.breaks) {
      if (brk.kind !== "bos") continue;
      const bull = brk.direction === "bullish";
      let origin: PABar | undefined;
      for (let ago = 1; ago <= c.cfg.orderBlocks.lookback; ago++) {
        const b = c.recent(ago);
        if (!b || b.index < brk.levelIndex) break;
        if (bull ? b.close < b.open : b.close > b.open) {
          origin = b;
          break;
        }
      }
      const displacement = origin ? (bull ? bar.close - origin.high : origin.low - bar.close) : NaN;
      if (!origin || !(displacement >= c.cfg.orderBlocks.minDisplacement * c.avgRange)) {
        s.rejected++; // a BOS without a qualifying displacement or origin candle (diagnostics)
        continue;
      }
      emit(c, {
        id: `ob:${brk.direction}:${origin.time}`,
        kind: "orderblock",
        type: bull ? "Bullish OB" : "Bearish OB",
        direction: brk.direction,
        created: origin,
        confirmed: bar,
        price: (origin.high + origin.low) / 2,
        upper: origin.high,
        lower: origin.low,
        sources: [origin, bar],
        status: "active",
        meta: {
          bosId: brk.obj.id,
          scope: brk.scope,
          originCandleTime: origin.time,
          displacement: Math.round(displacement * 1e8) / 1e8,
          displacementInRanges: Math.round((displacement / c.avgRange) * 100) / 100,
          penetration: 0,
        },
      });
    }
  },
});

/* ------------------------------------------------------------------------------------------------
 * Supply and demand zones
 * --------------------------------------------------------------------------------------------- */

/**
 * DEMAND ZONE (SRS §11.2, §11.4), checked when candle d closes:
 *   1. Departure: d is bullish with a body >= `departureBody` average ranges.
 *   2. Base: the 1..`maxBaseCandles` consecutive candles right before d, each with a range of at most
 *      `baseCandleRange` average ranges, together spanning at most `consolidationRange` average
 *      ranges, with no missing candles. The LONGEST base that qualifies is used.
 *   3. Minimum departure: d closes at least `minDeparture` average ranges above the base's high.
 *   Zone = the base's lowest low to its highest high. Supply mirrors this.
 * One base start candle gives at most one zone of each type.
 */
export const supplyDemand = defineDetector<Record<string, never>>({
  id: "supplydemand",
  name: "Supply and demand zones",
  init: () => ({}),
  onBar(_s, bar, c) {
    const p = c.cfg.supplyDemand;
    for (const z of live(c, "zone")) track(c, z, bar, p.partialMitigation);
    const ar = c.avgRange;
    if (!(ar > 0)) return;
    const body = Math.abs(bar.close - bar.open);
    if (body < p.departureBody * ar || bar.gapBefore) return;
    const bull = bar.close > bar.open;

    let base: PABar[] = [];
    for (let k = 1; k <= p.maxBaseCandles; k++) {
      const b = c.recent(k);
      if (!b || b.high - b.low > p.baseCandleRange * ar) break;
      const next = [b, ...base];
      const hi = Math.max(...next.map((x) => x.high)), lo = Math.min(...next.map((x) => x.low));
      if (hi - lo > p.consolidationRange * ar) break;
      base = next;
      if (b.gapBefore) break; // the base can't continue across missing candles
    }
    if (!base.length) return;
    const hi = Math.max(...base.map((x) => x.high)), lo = Math.min(...base.map((x) => x.low));
    const departure = bull ? bar.close - hi : lo - bar.close;
    if (departure < p.minDeparture * ar) return;
    emit(c, {
      id: `zone:${bull ? "demand" : "supply"}:${base[0].time}`,
      kind: "zone",
      type: bull ? "Demand" : "Supply",
      direction: bull ? "bullish" : "bearish",
      created: base[0],
      confirmed: bar,
      price: (hi + lo) / 2,
      upper: hi,
      lower: lo,
      sources: [...base, bar],
      status: "active",
      meta: { baseCandles: base.length, departure: Math.round(departure * 1e8) / 1e8, departureInRanges: Math.round((departure / ar) * 100) / 100, penetration: 0 },
    });
  },
});
