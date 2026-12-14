import { above, below, defineDetector, emit, live, near, transition, type StepContext } from "../detector";
import type { PABar, PAObject } from "../types";

/**
 * Support and resistance (Price Action SRS §12).
 *
 * LEVELS come from internal swing lows (support) and swing highs (resistance), grouped when they lie
 * within `tolerance` (0.1%) of each other. A level exists once `minSwings` (2) swings agree; until
 * then swings wait in a short candidate list. The level price is the average of its swings.
 *
 * TOUCHES: a later completed candle whose low comes within tolerance of a support (high, for
 * resistance) and closes back on the right side counts as a reaction. Touches closer together than
 * `touchSpacing` candles count once.
 *
 * BREAKOUT: a close beyond the level by more than the tolerance -> status "broken" (meta.brokenTime).
 *
 * ROLE REVERSAL: after a support breaks, the first candle that rallies back to it (high within
 * tolerance) and closes below it creates a NEW resistance object linked to the old support
 * (meta.flippedFrom), and vice versa. Support and resistance stay separate objects (SRS §12.4).
 *
 * STRENGTH (SRS §12.5), deterministic — see `levelStrength()`:
 *   3 × contributing swings + 1 × touches + recency (3 if the last reaction was within 50 candles,
 *   1 within 200, else 0).
 */

interface Candidate { id: string; price: number; index: number; time: number }
interface SrState {
  lows: Candidate[];
  highs: Candidate[];
  /** Broken levels waiting for a role reversal. */
  flips: { id: string; price: number; was: "support" | "resistance" }[];
}

export function levelStrength(o: PAObject, currentIndex: number): number {
  const swings = Number(o.meta.swings) || 0;
  const touches = Number(o.meta.touches) || 0;
  const since = currentIndex - (Number(o.meta.lastReactionIndex) || o.confirmedIndex);
  return 3 * swings + touches + (since <= 50 ? 3 : since <= 200 ? 1 : 0);
}

function create(c: StepContext, type: "support" | "resistance", group: Candidate[], bar: PABar, extra: PAObject["meta"] = {}): PAObject | null {
  const price = group.reduce((s, g) => s + g.price, 0) / group.length;
  const first = group[0];
  return emit(c, {
    id: `sr:${type}:${first.time}`,
    kind: "sr",
    type: type === "support" ? "Support" : "Resistance",
    direction: type === "support" ? "bullish" : "bearish",
    created: { ...bar, index: first.index, time: first.time },
    confirmed: bar,
    price,
    sources: group.map((g) => ({ ...bar, index: g.index, time: g.time })),
    status: "active",
    meta: { level: type, swings: group.length, swingIds: group.map((g) => g.id), touches: 0, lastReactionIndex: bar.index, lastReactionTime: bar.time, ...extra },
  });
}

export const supportResistance = defineDetector<SrState>({
  id: "sr",
  name: "Support and resistance",
  init: () => ({ lows: [], highs: [], flips: [] }),
  onBar(s, bar, c) {
    const p = c.cfg.supportResistance;
    const tol = p.tolerance;

    // 1. Existing levels: breakouts and touches.
    for (const lvl of live(c, "sr")) {
      if (lvl.confirmedIndex >= bar.index) continue;
      const support = lvl.meta.level === "support";
      const band = lvl.price * tol;
      const brokeOut = support ? below(bar.close, lvl.price - band, c.tick) : above(bar.close, lvl.price + band, c.tick);
      if (brokeOut) {
        transition(c, lvl, "broken", bar);
        lvl.meta.brokenTime = bar.time;
        s.flips.push({ id: lvl.id, price: lvl.price, was: support ? "support" : "resistance" });
        if (s.flips.length > 50) s.flips.shift();
        continue;
      }
      const touched = support ? near(bar.low, lvl.price, tol, c.tick) || bar.low < lvl.price : near(bar.high, lvl.price, tol, c.tick) || bar.high > lvl.price;
      if (touched && bar.index - (Number(lvl.meta.lastReactionIndex) || 0) >= p.touchSpacing) {
        lvl.meta.touches = (Number(lvl.meta.touches) || 0) + 1;
        lvl.meta.lastReactionIndex = bar.index;
        lvl.meta.lastReactionTime = bar.time;
      }
    }

    // 2. Role reversals of broken levels.
    s.flips = s.flips.filter((f) => {
      const old = c.store.objects[f.id];
      if (!old || old.endIndex === bar.index) return true; // broken on this candle: wait for the next
      const retest = f.was === "support" ? near(bar.high, f.price, tol, c.tick) && below(bar.close, f.price, c.tick) : near(bar.low, f.price, tol, c.tick) && above(bar.close, f.price, c.tick);
      if (!retest) return true;
      const type = f.was === "support" ? "resistance" : "support";
      create(c, type, [{ id: f.id, price: f.price, index: bar.index, time: bar.time }], bar, { flippedFrom: f.id, swings: 0, touches: 1 });
      return false;
    });

    // 3. New internal swings join or form levels.
    for (const sw of c.bus.swings) {
      if (sw.scope !== "internal") continue;
      const type = sw.side === "low" ? "support" : "resistance";
      const price = sw.obj.price;
      const existing = live(c, "sr").find((l) => l.meta.level === type && near(price, l.price, tol, c.tick));
      if (existing) {
        const ids = existing.meta.swingIds as string[];
        if (!ids.includes(sw.obj.id)) {
          ids.push(sw.obj.id);
          const n = (Number(existing.meta.swings) || 0) + 1;
          existing.price = (existing.price * (n - 1) + price) / n;
          existing.meta.swings = n;
          existing.meta.lastReactionIndex = sw.obj.createdIndex;
          existing.meta.lastReactionTime = sw.obj.createdTime;
          existing.sources.push({ index: sw.obj.createdIndex, time: sw.obj.createdTime });
        }
        continue;
      }
      const pool = sw.side === "low" ? s.lows : s.highs;
      const me: Candidate = { id: sw.obj.id, price, index: sw.obj.createdIndex, time: sw.obj.createdTime };
      const group = pool.filter((g) => near(price, g.price, tol, c.tick));
      if (group.length + 1 >= p.minSwings) {
        create(c, type, [...group, me], bar);
        for (const g of group) pool.splice(pool.indexOf(g), 1);
      } else {
        pool.push(me);
        if (pool.length > p.candidateMemory) pool.shift();
      }
    }
  },
});
