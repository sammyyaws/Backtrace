import type { Anchor, MarketData } from "./types";

/**
 * Magnet mode (Drawing Tools Spec §3.1): snaps a point to the nearest candle and, when close
 * enough in pixels, to that candle's open, high, low or close.
 *
 * @param logical   fractional bar index under the pointer
 * @param price     price under the pointer
 * @param yOf       price -> pixel converter (so "close enough" is measured on screen)
 * @param radiusPx  how near (in pixels) a candle value must be to attract the point
 */
export function snapToCandle(
  data: MarketData,
  axis: { toTime(logical: number): number },
  logical: number,
  price: number,
  yOf: (price: number) => number,
  radiusPx = 28,
): Anchor {
  const raw: Anchor = { time: axis.toTime(logical), price };
  if (data.count === 0) return raw;
  const i = Math.round(logical);
  if (i < 0 || i >= data.count) return raw; // only snap onto real candles
  const y = yOf(price);
  let best = price;
  let bestDist = radiusPx;
  for (const v of [data.open[i], data.high[i], data.low[i], data.close[i]]) {
    const d = Math.abs(yOf(v) - y);
    if (d < bestDist) {
      bestDist = d;
      best = v;
    }
  }
  return { time: data.times[i], price: best };
}
