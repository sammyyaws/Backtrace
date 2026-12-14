import { periodOf, sessionBounds, sessionOccurrence, type PeriodUnit } from "../calendar";
import { above, below, defineDetector, emit, transition, type StepContext } from "../detector";
import type { PABar, PAObject } from "../types";

/**
 * Previous-period levels (Price Action SRS §13), periodic opens (SRS §15) and trading sessions
 * (SRS §14). All of them depend on calendars, which come from config.ts.
 *
 * NEVER FROM PARTIAL DATA: the first loaded period usually starts part-way through. Its high/low
 * would look real but be wrong, so levels are only produced from periods we saw from their first
 * candle. A period counts as seen from the start when the candle before it would belong to the
 * previous period.
 */

/* ------------------------------------------------------------------------------------------------
 * Previous period levels and periodic opens
 * --------------------------------------------------------------------------------------------- */

interface PeriodTrack {
  id: number;
  /** Saw this period from its first candle. */
  complete: boolean;
  open: number;
  high: number;
  low: number;
  close: number;
  startTime: number;
  /** Level ids drawn during this period (completed when it ends). */
  levelIds: string[];
}
type PeriodState = Record<string, PeriodTrack | null>;

/** Which periods to track, their level names, and the longest chart interval they make sense on. */
const PERIODS: { key: string; unit: PeriodUnit; prefix: string; maxInterval: number; opens: string; prev: boolean; ny?: boolean }[] = [
  { key: "day", unit: "day", prefix: "PD", maxInterval: 86400 / 2, opens: "Daily open", prev: true },
  { key: "week", unit: "week", prefix: "PW", maxInterval: 86400, opens: "Weekly open", prev: true },
  { key: "month", unit: "month", prefix: "PM", maxInterval: 7 * 86400, opens: "Monthly open", prev: true },
  { key: "year", unit: "year", prefix: "PY", maxInterval: 31 * 86400, opens: "Yearly open", prev: false },
  // New York midnight open: a day starting 00:00 New York, whatever the market's own calendar.
  { key: "nymidnight", unit: "day", prefix: "NY", maxInterval: 3600, opens: "NY midnight open", prev: false, ny: true },
];

const SHORT_OPEN: Record<string, string> = { day: "DO", week: "WO", month: "MO", year: "YO", nymidnight: "NYMO" };

function addLevel(c: StepContext, track: PeriodTrack, type: string, label: string, price: number, bar: PABar, meta: PAObject["meta"]) {
  const obj = emit(c, {
    id: `level:${type}:${bar.time}`,
    kind: "level",
    type,
    direction: "neutral",
    created: bar,
    confirmed: bar,
    price,
    status: "active",
    meta: { label, ...meta },
  });
  if (obj) track.levelIds.push(obj.id);
}

export const periodLevels = defineDetector<PeriodState>({
  id: "periods",
  name: "Previous period levels and opens",
  init: () => Object.fromEntries(PERIODS.map((p) => [p.key, null])),
  onBar(s, bar, c) {
    for (const p of PERIODS) {
      if (c.intervalSec > p.maxInterval) continue;
      const cal = p.ny ? { timeZone: "America/New_York", dayStartHour: 0 } : c.calendar;
      const id = periodOf(bar.time, p.unit, cal);
      const cur = s[p.key];
      if (cur && cur.id === id) {
        cur.high = Math.max(cur.high, bar.high);
        cur.low = Math.min(cur.low, bar.low);
        cur.close = bar.close;
        continue;
      }
      // A new period starts on this candle: the old period's levels end here.
      if (cur) for (const lid of cur.levelIds) if (c.store.objects[lid]) transition(c, c.store.objects[lid], "completed", bar);
      const startedHere = cur !== null || periodOf(bar.time - c.intervalSec, p.unit, cal) !== id;
      const next: PeriodTrack = { id, complete: startedHere, open: bar.open, high: bar.high, low: bar.low, close: bar.close, startTime: bar.time, levelIds: [] };
      s[p.key] = next;
      const meta = { period: p.key, periodStart: bar.time };
      if (p.prev && cur?.complete) {
        const src = { sourcePeriodStart: cur.startTime, sourcePeriodEnd: bar.time };
        addLevel(c, next, `${p.prefix}H`, `Previous ${p.key} high`, cur.high, bar, { ...meta, ...src });
        addLevel(c, next, `${p.prefix}L`, `Previous ${p.key} low`, cur.low, bar, { ...meta, ...src });
        addLevel(c, next, `${p.prefix}O`, `Previous ${p.key} open`, cur.open, bar, { ...meta, ...src });
        addLevel(c, next, `${p.prefix}C`, `Previous ${p.key} close`, cur.close, bar, { ...meta, ...src });
      }
      if (startedHere) addLevel(c, next, SHORT_OPEN[p.key], p.opens, bar.open, bar, meta);
    }
  },
});

/* ------------------------------------------------------------------------------------------------
 * Trading sessions
 * --------------------------------------------------------------------------------------------- */

/**
 * SESSIONS (SRS §14): Asian, London and New York, hours in config.ts in each centre's own time zone
 * (so daylight saving moves them correctly). Only on charts of 1 hour or less: a 4-hour candle can't
 * say when inside it the session started.
 *
 * A candle belongs to a session when its OPEN time is inside the session hours. While a session runs
 * its object is "active" and its high/low/close update; it becomes "completed" on the first completed
 * candle after it (never from data that hasn't happened yet, SRS §14.5). A session we joined part-way
 * (start of the loaded data) is flagged meta.partial.
 *
 * OVERLAP: candles inside both London and New York build a separate "London/New York overlap" object.
 *
 * AFTER a session completes, until the same session starts again:
 *   - breakout: a candle CLOSES above its high (below its low)          -> session-event, once per side
 *   - sweep: a candle trades above its high but closes back inside      -> session-event, once per side
 */

interface SessionTrack { occurrence: number | null; objId: string | null; lastInIndex: number; lastInTime: number; done: string | null; flags: Record<string, boolean> }
type SessionState = Record<string, SessionTrack>;

function updateSession(o: PAObject, bar: PABar) {
  o.upper = Math.max(o.upper!, bar.high);
  o.lower = Math.min(o.lower!, bar.low);
  o.meta.close = bar.close;
  o.meta.range = o.upper - o.lower;
  o.meta.midpoint = (o.upper + o.lower) / 2;
  o.price = o.meta.midpoint;
}

function finishSession(c: StepContext, t: SessionTrack, bar: PABar) {
  const o = t.objId ? c.store.objects[t.objId] : undefined;
  if (o && o.status === "active") {
    transition(c, o, "completed", bar);
    // It ended with its last candle, not the candle that told us it ended.
    o.endIndex = t.lastInIndex;
    o.endTime = t.lastInTime;
    o.meta.closeTime = t.lastInTime;
    t.done = o.id;
    t.flags = {};
  }
  t.objId = null;
  t.occurrence = null;
}

function startSession(c: StepContext, t: SessionTrack, bar: PABar, id: string, type: string, name: string, meta: PAObject["meta"]) {
  const obj = emit(c, {
    id,
    kind: "session",
    type,
    direction: "neutral",
    created: bar,
    confirmed: bar,
    price: (bar.high + bar.low) / 2,
    upper: bar.high,
    lower: bar.low,
    status: "active",
    meta: { name, open: bar.open, close: bar.close, openTime: bar.time, range: bar.high - bar.low, midpoint: (bar.high + bar.low) / 2, ...meta },
  });
  t.objId = obj?.id ?? null;
}

/** Breakouts and sweeps of the last completed session. */
function afterSession(c: StepContext, t: SessionTrack, bar: PABar) {
  const o = t.done ? c.store.objects[t.done] : undefined;
  if (!o) return;
  const ev = (key: string, type: string, dir: "bullish" | "bearish", price: number) => {
    if (t.flags[key]) return;
    t.flags[key] = true;
    emit(c, {
      id: `session-event:${key}:${o.id}`,
      kind: "session-event",
      type,
      direction: dir,
      created: bar,
      confirmed: bar,
      price,
      status: "confirmed",
      meta: { sessionId: o.id, session: String(o.meta.name) },
    });
  };
  const name = String(o.meta.name);
  if (!t.flags.up) {
    if (above(bar.close, o.upper!, c.tick)) { ev("up", `${name} high breakout`, "bullish", o.upper!); t.flags.sweepUp = true; }
    else if (above(bar.high, o.upper!, c.tick)) ev("sweepUp", `${name} high sweep`, "bearish", o.upper!);
  }
  if (!t.flags.down) {
    if (below(bar.close, o.lower!, c.tick)) { ev("down", `${name} low breakout`, "bearish", o.lower!); t.flags.sweepDown = true; }
    else if (below(bar.low, o.lower!, c.tick)) ev("sweepDown", `${name} low sweep`, "bullish", o.lower!);
  }
}

const newTrack = (): SessionTrack => ({ occurrence: null, objId: null, lastInIndex: -1, lastInTime: 0, done: null, flags: {} });

export const sessions = defineDetector<SessionState>({
  id: "sessions",
  name: "Trading sessions",
  init: (cfg) => Object.fromEntries([...cfg.sessions.map((s) => [s.id, newTrack()]), ["overlap", newTrack()]]),
  onBar(s, bar, c) {
    if (c.intervalSec > 3600) return;
    const inside: Record<string, number | null> = {};
    for (const def of c.cfg.sessions) {
      const t = s[def.id];
      const occ = sessionOccurrence(bar.time, def);
      inside[def.id] = occ;
      if (t.objId && occ !== t.occurrence) finishSession(c, t, bar);
      if (occ === null) {
        afterSession(c, t, bar);
        continue;
      }
      if (t.objId) updateSession(c.store.objects[t.objId], bar);
      else {
        const { start, end } = sessionBounds(occ, def);
        // Joined after its start (at least one of its candles is missing, e.g. at the start of the data).
        const partial = bar.time - start >= c.intervalSec;
        startSession(c, t, bar, `session:${def.id}:${bar.time}`, def.id, def.name, { sessionStart: start, sessionEnd: end, timeZone: def.timeZone, partial });
        t.occurrence = occ;
        t.done = null; // a new occurrence replaces the old one for breakout tracking
        t.flags = {};
      }
      t.lastInIndex = bar.index;
      t.lastInTime = bar.time;
    }
    // London / New York overlap.
    const ov = s.overlap;
    const both = inside.london !== null && inside.london !== undefined && inside.newyork !== null && inside.newyork !== undefined;
    if (ov.objId && !both) finishSession(c, ov, bar);
    if (both) {
      if (ov.objId) updateSession(c.store.objects[ov.objId], bar);
      else startSession(c, ov, bar, `session:overlap:${bar.time}`, "overlap", "London/New York overlap", {});
      ov.occurrence = inside.newyork ?? null;
      ov.lastInIndex = bar.index;
      ov.lastInTime = bar.time;
    }
  },
});
