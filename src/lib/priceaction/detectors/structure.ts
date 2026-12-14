import { above, below, defineDetector, emit, transition, type StepContext } from "../detector";
import type { PABar, PAObject } from "../types";

/**
 * Market structure, Break of Structure and Change of Character (Price Action SRS §4, §6, §7).
 *
 * Internal (3-candle swings) and external (10-candle swings) structure are tracked separately with
 * identical rules (SRS §4.7).
 *
 * STRUCTURE STATE ("bias") — a deterministic rule (SRS §4.5):
 *   - Starts "undetermined" (SRS §4.7: incomplete structures stay undetermined).
 *   - Swing sequence: once there are two confirmed highs and two confirmed lows, the latest
 *     classifications give: HH + HL = bullish, LH + LL = bearish, anything else = ranging (§4.3–4.5).
 *     The sequence sets the bias while it is undetermined or ranging. A directional bias only turns
 *     "ranging" when the newest high AND low both formed after the last structure break and show no
 *     direction (price stopped trending).
 *   - Breaks: a completed candle CLOSING beyond the latest unbroken confirmed swing (wicks don't count,
 *     SRS §6.5) sets the bias to the break's direction.
 *
 * EVENTS for a close above the latest swing high (mirror for lows):
 *   - bias bullish  -> bullish BOS   (continuation, SRS §6.2)
 *   - bias bearish  -> bullish CHoCH (against the trend, SRS §7.2; the swing high in a downtrend is
 *                      the protected lower high)
 *   - undetermined / ranging -> no BOS or CHoCH: there was no established direction to continue or
 *     reverse (SRS §24.3 "breakout without established structure"); the bias becomes bullish.
 * A swing can be broken only once, so one break never creates two events (SRS §6.4-9, §7.5).
 *
 * STRUCTURE OBJECTS (SRS §4.8): every time the bias changes, the running structure object is
 * archived and a new one starts, so the full history of transitions is kept (SRS §4.6, §4.7).
 */

type Bias = "bullish" | "bearish" | "ranging" | "undetermined";
interface Level { id: string; price: number; index: number; time: number; crossed: boolean }
interface ScopeState {
  high: Level | null;
  low: Level | null;
  lastHighCls: string;
  lastLowCls: string;
  bias: Bias;
  lastBreak: number;
  structureId: string | null;
}
type StructureState = Record<"internal" | "external", ScopeState>;

const fresh = (): ScopeState => ({ high: null, low: null, lastHighCls: "", lastLowCls: "", bias: "undetermined", lastBreak: -1, structureId: null });

function sequence(st: ScopeState): Bias | null {
  if (!st.lastHighCls || !st.lastLowCls || st.lastHighCls === "H" || st.lastLowCls === "L") return null;
  if (st.lastHighCls === "HH" && st.lastLowCls === "HL") return "bullish";
  if (st.lastHighCls === "LH" && st.lastLowCls === "LL") return "bearish";
  return "ranging";
}

/** Start a new structure object (archiving the previous one) when the bias changes. */
function setBias(c: StepContext, st: ScopeState, scope: string, bias: Bias, bar: PABar, reason: string) {
  if (bias === st.bias) return;
  const prev = st.structureId ? c.store.objects[st.structureId] : null;
  if (prev && prev.status === "active") transition(c, prev, "archived", bar);
  st.bias = bias;
  const obj = emit(c, {
    id: `structure:${scope}:${bar.time}`,
    kind: "structure",
    type: scope,
    direction: bias === "bullish" ? "bullish" : bias === "bearish" ? "bearish" : "neutral",
    created: bar,
    confirmed: bar,
    price: bar.close,
    status: "active",
    meta: {
      state: bias,
      reason,
      previous: prev ? String(prev.meta.state) : "undetermined",
      swingHighId: st.high?.id ?? "",
      swingHighPrice: st.high?.price ?? NaN,
      swingLowId: st.low?.id ?? "",
      swingLowPrice: st.low?.price ?? NaN,
      lastUpdate: bar.time,
    },
  });
  if (obj) st.structureId = obj.id;
}

/** Keep the running structure object's reference swings and update time current. */
function touchStructure(c: StepContext, st: ScopeState, bar: PABar) {
  const obj: PAObject | undefined = st.structureId ? c.store.objects[st.structureId] : undefined;
  if (!obj || obj.status !== "active") return;
  obj.meta.swingHighId = st.high?.id ?? "";
  obj.meta.swingHighPrice = st.high?.price ?? NaN;
  obj.meta.swingLowId = st.low?.id ?? "";
  obj.meta.swingLowPrice = st.low?.price ?? NaN;
  obj.meta.lastUpdate = bar.time;
}

export const structure = defineDetector<StructureState>({
  id: "structure",
  name: "Market structure, BOS and CHoCH",
  init: () => ({ internal: fresh(), external: fresh() }),
  onBar(s, bar, c) {
    // 1. New confirmed swings update the reference levels and the swing sequence.
    for (const sw of c.bus.swings) {
      const st = s[sw.scope];
      const level: Level = { id: sw.obj.id, price: sw.obj.price, index: sw.obj.createdIndex, time: sw.obj.createdTime, crossed: false };
      if (sw.side === "high") { st.high = level; st.lastHighCls = sw.obj.type; }
      else { st.low = level; st.lastLowCls = sw.obj.type; }
      const seq = sequence(st);
      if (seq) {
        if (st.bias === "undetermined" || st.bias === "ranging") setBias(c, st, sw.scope, seq, bar, `swing sequence ${st.lastHighCls}/${st.lastLowCls}`);
        else if (seq === "ranging" && st.high && st.low && st.lastBreak < Math.min(st.high.index, st.low.index)) setBias(c, st, sw.scope, "ranging", bar, `swing sequence ${st.lastHighCls}/${st.lastLowCls} after the last break`);
      }
      touchStructure(c, st, bar);
    }

    // 2. Closes beyond the latest unbroken swings.
    for (const scope of ["internal", "external"] as const) {
      const st = s[scope];
      for (const side of ["high", "low"] as const) {
        const level = side === "high" ? st.high : st.low;
        if (!level || level.crossed) continue;
        const broke = side === "high" ? above(bar.close, level.price, c.tick) : below(bar.close, level.price, c.tick);
        if (!broke) continue;
        level.crossed = true; // a level breaks once: no duplicate BOS/CHoCH (SRS §6.4-9)
        const dir = side === "high" ? "bullish" : "bearish";
        const kind = st.bias === dir ? "bos" : st.bias === (dir === "bullish" ? "bearish" : "bullish") ? "choch" : "unclassified";
        const brokenSwing = c.store.objects[level.id];
        let obj: PAObject | null = null;
        if (kind !== "unclassified") {
          obj = emit(c, {
            id: `${kind}:${scope}:${side}:${level.time}`,
            kind,
            type: scope,
            direction: dir,
            created: { ...bar, index: level.index, time: level.time },
            confirmed: bar,
            price: level.price,
            sources: [{ ...bar, index: level.index, time: level.time }, bar],
            status: "confirmed",
            meta: {
              scope,
              brokenLevel: level.price,
              brokenSwingId: level.id,
              brokenSwingType: brokenSwing?.type ?? "",
              breakoutPrice: bar.close,
              breakoutTime: bar.time,
              structureId: st.structureId ?? "",
              biasBefore: st.bias,
            },
          });
          if (obj) {
            obj.endIndex = bar.index; // the line runs from the swing to the breakout candle
            obj.endTime = bar.time;
          }
        }
        st.lastBreak = bar.index;
        setBias(c, st, scope, dir, bar, kind === "unclassified" ? `first break (${dir}) with no established structure` : `${kind.toUpperCase()} ${dir}`);
        if (obj) c.bus.breaks.push({ obj, kind, direction: dir, scope, levelIndex: level.index });
      }
      touchStructure(c, st, bar);
    }
  },
});

/** Current bias per scope (for the panel and the inspector). */
export const structureBias = (s: StructureState) => ({ internal: s.internal.bias, external: s.external.bias });
