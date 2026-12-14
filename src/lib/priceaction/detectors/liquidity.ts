import { above, below, defineDetector, emit, live, near, transition } from "../detector";

/**
 * Liquidity pools and sweeps (Price Action SRS §8).
 *
 * POOLS
 *   - Every confirmed swing high is buy-side liquidity (BSL, stops rest above it); every swing low is
 *     sell-side liquidity (SSL). Scope "internal" or "external" comes from the swing; when the same
 *     candle is later confirmed as an external swing, its pool is upgraded to external.
 *   - Equal highs / lows (SRS §8.3–8.5): a new swing within the equal tolerance (0.05% of price) of a
 *     live pool on the same side JOINS that pool instead of making a new one. The pool becomes EQH /
 *     EQL, keeps every contributing swing, and its representative price is the most extreme
 *     contributor (the highest of equal highs, the lowest of equal lows), where the stops would sit.
 *
 * SWEEPS (SRS §8.6), checked on completed candles after the pool is confirmed:
 *   - BSL: the candle trades above the pool by MORE THAN THE EQUAL TOLERANCE and CLOSES back at or
 *     below it. (A high within the tolerance is an equal high, which joins the pool instead; without
 *     this, equal highs would always "sweep" each other and could never form.)
 *     -> bearish sweep event; the pool becomes "swept".
 *   - If instead the candle closes above the pool, liquidity was taken by a breakout: the pool becomes
 *     "broken" and no sweep event is created.
 *   - SSL mirrors this. Each pool can be swept or broken only once (duplicate prevention, SRS §24.4).
 */

export const liquidity = defineDetector<Record<string, never>>({
  id: "liquidity",
  name: "Liquidity pools and sweeps",
  init: () => ({}),
  onBar(_s, bar, c) {
    // 1. Sweeps / breaks of pools that existed before this candle.
    for (const pool of live(c, "liquidity")) {
      if (pool.confirmedIndex >= bar.index) continue;
      const buySide = pool.meta.side === "buy";
      const tol = pool.price * c.cfg.swings.equalTolerance;
      const pierced = buySide ? above(bar.high, pool.price + tol, c.tick) : below(bar.low, pool.price - tol, c.tick);
      if (!pierced) continue;
      const closedBeyond = buySide ? above(bar.close, pool.price, c.tick) : below(bar.close, pool.price, c.tick);
      if (closedBeyond) {
        transition(c, pool, "broken", bar);
        pool.meta.brokenTime = bar.time;
        continue;
      }
      if (transition(c, pool, "swept", bar)) {
        const sweepPrice = buySide ? bar.high : bar.low;
        pool.meta.sweepTime = bar.time;
        pool.meta.sweepPrice = sweepPrice;
        emit(c, {
          id: `sweep:${pool.id}`,
          kind: "sweep",
          type: `${pool.type} sweep`,
          direction: buySide ? "bearish" : "bullish",
          created: bar,
          confirmed: bar,
          price: pool.price,
          sources: [bar],
          status: "confirmed",
          meta: { liquidityId: pool.id, liquidityType: pool.type, sweepPrice, scope: pool.meta.scope },
        });
      }
    }

    // 2. New swings create or join pools.
    for (const sw of c.bus.swings) {
      const side = sw.side === "high" ? "buy" : "sell";
      const own = c.store.objects[`liq:${side}:${sw.obj.createdTime}`];
      if (own) {
        if (sw.scope === "external") own.meta.scope = "external"; // same candle, now also a major swing
        continue;
      }
      const price = sw.obj.price;
      const match = live(c, "liquidity")
        .filter((p) => p.meta.side === side && near(price, p.price, c.cfg.swings.equalTolerance, c.tick))
        .sort((a, b) => Math.abs(a.price - price) - Math.abs(b.price - price))[0];
      if (match) {
        const ids = match.meta.swingIds as string[];
        if (!ids.includes(sw.obj.id)) {
          ids.push(sw.obj.id);
          match.type = side === "buy" ? "EQH" : "EQL";
          match.price = side === "buy" ? Math.max(match.price, price) : Math.min(match.price, price);
          match.meta.contributors = ids.length;
          match.meta.lastSwingTime = sw.obj.createdTime;
          if (sw.scope === "external") match.meta.scope = "external";
          match.sources.push({ index: sw.obj.createdIndex, time: sw.obj.createdTime });
        }
        continue;
      }
      emit(c, {
        id: `liq:${side}:${sw.obj.createdTime}`,
        kind: "liquidity",
        type: side === "buy" ? "BSL" : "SSL",
        direction: side === "buy" ? "bearish" : "bullish",
        created: { ...bar, index: sw.obj.createdIndex, time: sw.obj.createdTime },
        confirmed: bar,
        price,
        status: "active",
        meta: { side, scope: sw.scope, swingIds: [sw.obj.id], contributors: 1, origin: sw.side === "high" ? "swing high" : "swing low" },
      });
    }
  },
});
