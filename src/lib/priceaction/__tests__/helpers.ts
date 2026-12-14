import { PriceActionEngine, type PAObject, type RawCandle } from "../index";

/** Monday 1 January 2024, 00:00 UTC. */
export const T0 = 1704067200;
export const H = 3600;

/** Candles from [open, high, low, close] tuples, one hour apart from `start`. */
export function candles(rows: [number, number, number, number][], start = T0, step = H): RawCandle[] {
  return rows.map(([o, h, l, c], i) => ({ time: start + i * step, open: o, high: h, low: l, close: c, volume: 100 }));
}

/**
 * A price path through `points`, `per` candles per leg. Each candle moves from the previous close
 * toward the next point; wicks stick out 0.05. The candle that reaches a turning point is the swing
 * (its neighbours share its extreme only via their open, which the tie-break rule resolves).
 */
export function path(points: number[], per = 5): [number, number, number, number][] {
  const rows: [number, number, number, number][] = [];
  let prev = points[0];
  for (let p = 1; p < points.length; p++) {
    const from = points[p - 1], to = points[p];
    for (let k = 1; k <= per; k++) {
      const close = from + ((to - from) * k) / per;
      rows.push([prev, Math.max(prev, close) + 0.05, Math.min(prev, close) - 0.05, close]);
      prev = close;
    }
  }
  return rows;
}

export function run(rows: RawCandle[], opts: { lastComplete?: boolean; now?: number; tick?: number } = {}) {
  const e = new PriceActionEngine({ symbol: "TEST", timeframe: "1h", tick: opts.tick ?? 0.01, assetClass: "crypto" });
  e.update(rows, opts.now ?? 4e9, { lastComplete: opts.lastComplete ?? true });
  return e;
}

export const of = (e: PriceActionEngine, kind: PAObject["kind"], filter: (o: PAObject) => boolean = () => true) => e.query({ kinds: [kind] }).filter(filter);
export const internal = (o: PAObject) => o.meta.scope === "internal";
