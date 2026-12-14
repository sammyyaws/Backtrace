import type { PriceActionConfig } from "../config";
import { defineDetector, emit, near } from "../detector";
import type { Direction, PABar } from "../types";

/**
 * Candlestick patterns (Price Action SRS §16). Exact rules, using these measures of a candle:
 *   range = high − low (patterns need range > 0), body = |close − open|,
 *   upper = high − max(open, close), lower = min(open, close) − low,
 *   bull = close > open, bear = close < open, mid(c) = (open + close) / 2.
 * Thresholds (fractions of the range) come from config.patterns:
 *   dojiBody 10%, shortShadow 10%, longShadow 60%, smallBody 35%, hammerShadow 2× body,
 *   spinBody 30%, spinShadow 25%, marubozuBody 95%, longBody 50%, tweezerTolerance 0.05%.
 *
 * SINGLE (c = this candle, p = previous candle)
 *   Doji              body <= dojiBody·range (and not dragonfly / gravestone)            neutral
 *   Dragonfly Doji    doji, upper <= shortShadow·range, lower >= longShadow·range        bullish
 *   Gravestone Doji   doji, lower <= shortShadow·range, upper >= longShadow·range        bearish
 *   Hammer            dojiBody < body/range <= smallBody, lower >= hammerShadow·body,
 *                     upper <= shortShadow·range, p bearish                              bullish
 *   Hanging Man       same shape as Hammer, p bullish                                    bearish
 *   Inverted Hammer   mirror shape (long upper shadow), p bearish                        bullish
 *   Shooting Star     inverted-hammer shape, p bullish                                   bearish
 *   Marubozu          body >= marubozuBody·range                                         by colour
 *   Spinning Top      dojiBody < body/range <= spinBody, both shadows >= spinShadow·range neutral
 *   (Hammer vs Hanging Man and Inverted Hammer vs Shooting Star share a shape; only the previous
 *   candle's colour separates them. No wider trend filter is applied, SRS §16.6.)
 *
 * TWO (a = previous, b = this)
 *   Bullish Engulfing  a bear, b bull, b.open <= a.close, b.close >= a.open, body(b) > body(a)
 *   Bearish Engulfing  mirror
 *   Bullish Harami     a bear with long body, b bull, b's body inside a's body, body(b) < body(a)
 *   Bearish Harami     mirror
 *   Piercing Line      a bear with long body, b bull, b.open <= a.close, mid(a) < b.close < a.open
 *   Dark Cloud Cover   a bull with long body, b bear, b.open >= a.close, a.open < b.close < mid(a)
 *   Tweezer Top        a bull, b bear, highs equal (within tweezerTolerance)
 *   Tweezer Bottom     a bear, b bull, lows equal
 *
 * THREE (a, b, c oldest to newest)
 *   Morning Star       a bear long body, body(b) < 0.5·body(a), c bull closing above mid(a)
 *   Evening Star       mirror
 *   Three White Soldiers  all bull with long bodies, each close above the previous close, each open
 *                         inside the previous body
 *   Three Black Crows     mirror
 *   Three Inside Up    Bullish Harami (a, b) and c bull closing above a.open
 *   Three Inside Down  mirror
 *   Three Outside Up   Bullish Engulfing (a, b) and c bull closing above b.close
 *   Three Outside Down mirror
 *
 * A pattern is confirmed when its last candle closes; on the forming candle it is "developing".
 * Candles separated by missing data never form a multi-candle pattern.
 */

type P = PriceActionConfig["patterns"];
interface Found { type: string; dir: Direction; candles: number }

const range = (c: PABar) => c.high - c.low;
const body = (c: PABar) => Math.abs(c.close - c.open);
const upper = (c: PABar) => c.high - Math.max(c.open, c.close);
const lower = (c: PABar) => Math.min(c.open, c.close) - c.low;
const bull = (c: PABar) => c.close > c.open;
const bear = (c: PABar) => c.close < c.open;
const mid = (c: PABar) => (c.open + c.close) / 2;
const longBody = (c: PABar, p: P) => range(c) > 0 && body(c) >= p.longBody * range(c);

function isDoji(c: PABar, p: P) { return range(c) > 0 && body(c) <= p.dojiBody * range(c); }
function hammerShape(c: PABar, p: P) {
  const r = range(c), b = body(c);
  return r > 0 && b > p.dojiBody * r && b <= p.smallBody * r && lower(c) >= p.hammerShadow * b && upper(c) <= p.shortShadow * r;
}
function invertedShape(c: PABar, p: P) {
  const r = range(c), b = body(c);
  return r > 0 && b > p.dojiBody * r && b <= p.smallBody * r && upper(c) >= p.hammerShadow * b && lower(c) <= p.shortShadow * r;
}
const engulfUp = (a: PABar, b: PABar) => bear(a) && bull(b) && b.open <= a.close && b.close >= a.open && body(b) > body(a);
const engulfDown = (a: PABar, b: PABar) => bull(a) && bear(b) && b.open >= a.close && b.close <= a.open && body(b) > body(a);
const haramiUp = (a: PABar, b: PABar, p: P) => bear(a) && longBody(a, p) && bull(b) && b.close <= a.open && b.open >= a.close && body(b) < body(a);
const haramiDown = (a: PABar, b: PABar, p: P) => bull(a) && longBody(a, p) && bear(b) && b.close >= a.open && b.open <= a.close && body(b) < body(a);

/** Every pattern that ends on `c`. `b`/`a` are the 1 and 2 previous candles (if consecutive). */
export function findPatterns(c: PABar, b: PABar | undefined, a: PABar | undefined, p: P, tick: number): Found[] {
  const out: Found[] = [];
  const add = (type: string, dir: Direction, candles: number) => out.push({ type, dir, candles });
  const r = range(c);

  // Single candle
  if (isDoji(c, p)) {
    if (upper(c) <= p.shortShadow * r && lower(c) >= p.longShadow * r) add("Dragonfly Doji", "bullish", 1);
    else if (lower(c) <= p.shortShadow * r && upper(c) >= p.longShadow * r) add("Gravestone Doji", "bearish", 1);
    else add("Doji", "neutral", 1);
  } else if (r > 0) {
    if (body(c) >= p.marubozuBody * r) add(bull(c) ? "Bullish Marubozu" : "Bearish Marubozu", bull(c) ? "bullish" : "bearish", 1);
    if (b && hammerShape(c, p)) {
      if (bear(b)) add("Hammer", "bullish", 1);
      else if (bull(b)) add("Hanging Man", "bearish", 1);
    }
    if (b && invertedShape(c, p)) {
      if (bear(b)) add("Inverted Hammer", "bullish", 1);
      else if (bull(b)) add("Shooting Star", "bearish", 1);
    }
    if (body(c) <= p.spinBody * r && upper(c) >= p.spinShadow * r && lower(c) >= p.spinShadow * r) add("Spinning Top", "neutral", 1);
  }
  if (!b) return out;

  // Two candles
  if (engulfUp(b, c)) add("Bullish Engulfing", "bullish", 2);
  if (engulfDown(b, c)) add("Bearish Engulfing", "bearish", 2);
  if (haramiUp(b, c, p)) add("Bullish Harami", "bullish", 2);
  if (haramiDown(b, c, p)) add("Bearish Harami", "bearish", 2);
  if (bear(b) && longBody(b, p) && bull(c) && c.open <= b.close && c.close > mid(b) && c.close < b.open) add("Piercing Line", "bullish", 2);
  if (bull(b) && longBody(b, p) && bear(c) && c.open >= b.close && c.close < mid(b) && c.close > b.open) add("Dark Cloud Cover", "bearish", 2);
  if (bull(b) && bear(c) && near(c.high, b.high, p.tweezerTolerance, tick)) add("Tweezer Top", "bearish", 2);
  if (bear(b) && bull(c) && near(c.low, b.low, p.tweezerTolerance, tick)) add("Tweezer Bottom", "bullish", 2);
  if (!a) return out;

  // Three candles
  if (bear(a) && longBody(a, p) && body(b) < 0.5 * body(a) && bull(c) && c.close > mid(a)) add("Morning Star", "bullish", 3);
  if (bull(a) && longBody(a, p) && body(b) < 0.5 * body(a) && bear(c) && c.close < mid(a)) add("Evening Star", "bearish", 3);
  const soldiers = [a, b, c].every((x) => bull(x) && longBody(x, p)) && b.close > a.close && c.close > b.close && b.open >= a.open && b.open <= a.close && c.open >= b.open && c.open <= b.close;
  if (soldiers) add("Three White Soldiers", "bullish", 3);
  const crows = [a, b, c].every((x) => bear(x) && longBody(x, p)) && b.close < a.close && c.close < b.close && b.open <= a.open && b.open >= a.close && c.open <= b.open && c.open >= b.close;
  if (crows) add("Three Black Crows", "bearish", 3);
  if (haramiUp(a, b, p) && bull(c) && c.close > a.open) add("Three Inside Up", "bullish", 3);
  if (haramiDown(a, b, p) && bear(c) && c.close < a.open) add("Three Inside Down", "bearish", 3);
  if (engulfUp(a, b) && bull(c) && c.close > b.close) add("Three Outside Up", "bullish", 3);
  if (engulfDown(a, b) && bear(c) && c.close < b.close) add("Three Outside Down", "bearish", 3);
  return out;
}

export const PATTERN_NAMES = [
  "Doji", "Dragonfly Doji", "Gravestone Doji", "Hammer", "Inverted Hammer", "Hanging Man", "Shooting Star", "Bullish Marubozu", "Bearish Marubozu", "Spinning Top",
  "Bullish Engulfing", "Bearish Engulfing", "Bullish Harami", "Bearish Harami", "Piercing Line", "Dark Cloud Cover", "Tweezer Top", "Tweezer Bottom",
  "Morning Star", "Evening Star", "Three White Soldiers", "Three Black Crows", "Three Inside Up", "Three Inside Down", "Three Outside Up", "Three Outside Down",
];

export const patterns = defineDetector<Record<string, never>>({
  id: "patterns",
  name: "Candlestick patterns",
  init: () => ({}),
  onBar(_s, bar, c) {
    // Previous candles only count when no candles are missing in between.
    const b = bar.gapBefore ? undefined : c.recent(1);
    const a = b && !b.gapBefore ? c.recent(2) : undefined;
    for (const f of findPatterns(bar, b, a, c.cfg.patterns, c.tick)) {
      const involved = [a, b, bar].slice(3 - f.candles) as PABar[];
      emit(c, {
        id: `pattern:${f.type}:${bar.time}`,
        kind: "pattern",
        type: f.type,
        direction: f.dir,
        created: involved[0],
        confirmed: bar,
        price: f.dir === "bearish" ? Math.max(...involved.map((x) => x.high)) : Math.min(...involved.map((x) => x.low)),
        sources: involved,
        status: "confirmed",
        meta: { candles: f.candles },
      });
    }
  },
});
