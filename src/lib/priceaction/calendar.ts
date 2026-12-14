import type { MarketCalendar, SessionDef } from "./config";

/**
 * Price Action Engine — time zones, trading days and sessions (Price Action SRS §13.5, §14.5, §15).
 *
 * All candles are UTC. Periods and sessions are defined in a market's local time, so we convert with
 * the browser's time-zone database (Intl), which knows every daylight-saving change, past and future.
 *
 * Converting every candle through Intl is slow, so we look up the zone's UTC offset once per hour
 * (offsets only change on whole hours for the zones we use) and cache it.
 */

const DAY = 86400;
const formatters = new Map<string, Intl.DateTimeFormat>();
const offsets = new Map<string, number>();

/** Seconds to add to a UTC time to get local wall-clock time in `tz` (e.g. +3600 for London in summer). */
export function tzOffset(time: number, tz: string): number {
  if (tz === "UTC") return 0;
  const hour = Math.floor(time / 3600);
  const key = `${tz}|${hour}`;
  const hit = offsets.get(key);
  if (hit !== undefined) return hit;
  let fmt = formatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    formatters.set(tz, fmt);
  }
  const at = hour * 3600;
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(at * 1000))) if (part.type !== "literal") p[part.type] = Number(part.value);
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000;
  const off = local - at;
  if (offsets.size > 50000) offsets.clear(); // keep memory bounded on very long sessions
  offsets.set(key, off);
  return off;
}

export type PeriodUnit = "day" | "week" | "month" | "year";

/**
 * Number identifying the trading period a candle belongs to (same number = same period).
 * A trading day starts at `dayStartHour` local time; weeks start on the trading day that begins on
 * Monday (for FX that is Sunday 17:00 New York); months and years follow the trading day's date.
 */
export function periodOf(time: number, unit: PeriodUnit, cal: MarketCalendar): number {
  const local = time + tzOffset(time, cal.timeZone) - cal.dayStartHour * 3600;
  // With a 17:00 start, the day that starts Sunday 17:00 is Monday's trading day: shift forward.
  const shifted = cal.dayStartHour > 0 ? local + DAY : local;
  const day = Math.floor(shifted / DAY);
  switch (unit) {
    case "day":
      return day;
    case "week":
      return Math.floor((day + 3) / 7); // 1 Jan 1970 was a Thursday; +3 makes weeks start on Monday
    case "month": {
      const d = new Date(day * DAY * 1000);
      return d.getUTCFullYear() * 12 + d.getUTCMonth();
    }
    case "year":
      return new Date(day * DAY * 1000).getUTCFullYear();
  }
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/**
 * Which occurrence of a session a candle falls in, or null when the candle is outside it.
 * The id is the local date of the session, so every bar of one session shares it.
 * Membership is decided by the candle's OPEN time.
 */
export function sessionOccurrence(time: number, s: SessionDef): number | null {
  const local = time + tzOffset(time, s.timeZone);
  const day = Math.floor(local / DAY);
  const weekday = (day + 4) % 7; // 0 = Sunday
  if (s.weekdaysOnly && (weekday === 0 || weekday === 6)) return null;
  const m = Math.floor((local - day * DAY) / 60);
  return m >= minutes(s.start) && m < minutes(s.end) ? day : null;
}

/** UTC time at which an occurrence (local day number) of a session starts and ends. */
export function sessionBounds(day: number, s: SessionDef): { start: number; end: number } {
  const localStart = day * DAY + minutes(s.start) * 60;
  const localEnd = day * DAY + minutes(s.end) * 60;
  // Convert local wall time back to UTC using the offset at (approximately) that moment.
  const start = localStart - tzOffset(localStart - tzOffset(localStart, s.timeZone), s.timeZone);
  const end = localEnd - tzOffset(localEnd - tzOffset(localEnd, s.timeZone), s.timeZone);
  return { start, end };
}
