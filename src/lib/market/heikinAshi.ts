import type { Candle } from "./types";

/** Convert regular candles to Heikin Ashi candles (SRS §3.2). */
export function toHeikinAshi(candles: readonly Candle[]): Candle[] {
  const out: Candle[] = [];
  let prevOpen = 0;
  let prevClose = 0;

  candles.forEach((c, i) => {
    const close = (c.open + c.high + c.low + c.close) / 4;
    const open = i === 0 ? (c.open + c.close) / 2 : (prevOpen + prevClose) / 2;
    const high = Math.max(c.high, open, close);
    const low = Math.min(c.low, open, close);
    out.push({ time: c.time, open, high, low, close, volume: c.volume });
    prevOpen = open;
    prevClose = close;
  });

  return out;
}
