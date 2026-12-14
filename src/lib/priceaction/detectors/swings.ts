import { above, defineDetector, emit, near, type StepContext } from "../detector";
import type { PABar } from "../types";

/**
 * Swing highs and lows (Price Action SRS §5).
 *
 * A candle c is a swing high when, with L = swing length (3 for internal, 10 for external):
 *   high[c] > high[c-1..c-L]   (strictly higher than every candle on the left), and
 *   high[c] >= high[c+1..c+L]  (no candle on the right is higher).
 * Swing lows mirror this with lows.
 *
 * TIE-BREAKING POLICY (SRS §5.5): when several adjacent candles share the same extreme, the EARLIEST
 * of them is the swing. The right side allows equality, the left side doesn't, so only the first
 * candle of a run of equal highs can pass both tests. "Equal" means within half a tick (SRS §3.4).
 *
 * CONFIRMATION (SRS §5.4): a swing is confirmed only on the close of the L-th candle after it, so
 * `confirmedIndex = c + L`. Before that, the latest possible swing is reported as a "candidate"
 * (developing) object by `preview`, which never becomes history by itself.
 *
 * CLASSIFICATION (SRS §5.6): each confirmed swing is compared with the previous confirmed swing of
 * the same side and scope: HH / LH / EQH for highs, HL / LL / EQL for lows, "equal" meaning within
 * the equal tolerance (0.05%). The first swing of each side has no classification ("H" / "L").
 */

type Scope = "internal" | "external";
interface SideState {
  /** Previous confirmed swing price (NaN before the first). */
  lastPrice: number;
}
interface SwingState {
  internal: { high: SideState; low: SideState };
  external: { high: SideState; low: SideState };
}

const SIDES = ["high", "low"] as const;

/** Is candle `c` (L back from the current one) a swing on `side`, judged with L candles each side? */
function isSwing(c: StepContext, L: number, side: "high" | "low", rightSoFar = L): boolean {
  const cand = c.recent(rightSoFar);
  if (!cand) return false;
  const v = (b: PABar) => (side === "high" ? b.high : -b.low);
  const t = c.tick;
  for (let k = 1; k <= L; k++) {
    const left = c.recent(rightSoFar + k);
    if (!left || !above(v(cand), v(left), t)) return false; // strictly beyond every left candle
  }
  for (let k = 1; k <= rightSoFar; k++) {
    const right = c.recent(rightSoFar - k)!;
    if (above(v(right), v(cand), t)) return false; // no right candle beyond it (ties allowed)
  }
  return true;
}

export const swings = defineDetector<SwingState>({
  id: "swings",
  name: "Swing highs and lows",
  init: () => ({
    internal: { high: { lastPrice: NaN }, low: { lastPrice: NaN } },
    external: { high: { lastPrice: NaN }, low: { lastPrice: NaN } },
  }),
  onBar(s, bar, c) {
    const scopes: [Scope, number][] = [["internal", c.cfg.swings.internalLength], ["external", c.cfg.swings.externalLength]];
    for (const [scope, L] of scopes) {
      for (const side of SIDES) {
        if (!isSwing(c, L, side)) continue;
        const cand = c.recent(L)!;
        const price = side === "high" ? cand.high : cand.low;
        const st = s[scope][side];
        let cls: string;
        if (st.lastPrice !== st.lastPrice) cls = side === "high" ? "H" : "L";
        else if (near(price, st.lastPrice, c.cfg.swings.equalTolerance, c.tick)) cls = side === "high" ? "EQH" : "EQL";
        else if (price > st.lastPrice) cls = side === "high" ? "HH" : "HL";
        else cls = side === "high" ? "LH" : "LL";
        st.lastPrice = price;
        const obj = emit(c, {
          id: `swing:${scope}:${side}:${cand.time}`,
          kind: "swing",
          type: cls,
          direction: cls === "HH" || cls === "HL" ? "bullish" : cls === "LH" || cls === "LL" ? "bearish" : "neutral",
          created: cand,
          confirmed: bar,
          price,
          sources: [cand, bar],
          status: "confirmed",
          meta: { scope, side, classification: cls, length: L },
        });
        if (obj) c.bus.swings.push({ obj, scope, side });
      }
    }
  },
  /** Candidate swings: the newest candles that could still become internal swings. */
  preview(_s, c) {
    const L = c.cfg.swings.internalLength;
    for (let right = 0; right < L; right++) {
      for (const side of SIDES) {
        if (!isSwing(c, L, side, right)) continue;
        const cand = c.recent(right)!;
        emit(c, {
          id: `swing-candidate:${side}:${cand.time}`,
          kind: "swing",
          type: side === "high" ? "candidate high" : "candidate low",
          direction: "neutral",
          created: cand,
          confirmed: c.recent(0)!,
          price: side === "high" ? cand.high : cand.low,
          status: "candidate",
          meta: { scope: "internal", side, needs: `${L - right} more completed candle(s)` },
        });
      }
    }
  },
});
