import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, normalise, periodOf, sessionOccurrence, tzOffset } from "../index";
import { candles, of, run, T0, H } from "./helpers";

/** Price Action SRS §3.2 data validation, §13 previous periods, §14 sessions, §15 opens. */

describe("data validation", () => {
  it("drops impossible candles, keeps the newest duplicate, drops out-of-order candles and flags gaps", () => {
    const rows = [
      { time: T0, open: 10, high: 11, low: 9, close: 10.5 },
      { time: T0 + H, open: 10, high: 9, low: 11, close: 10 }, // high < low
      { time: T0 + H, open: 10, high: 12, low: 9, close: 13 }, // close above high
      { time: T0 + 2 * H, open: 10, high: 11, low: 9, close: 10 },
      { time: T0 + 2 * H, open: 10, high: 11.5, low: 9, close: 11 }, // duplicate: this copy wins
      { time: T0 + H, open: 10, high: 11, low: 9, close: 10 }, // out of order
      { time: T0 + 3 * H, open: 11, high: 12, low: 10, close: 11 },
      { time: T0 + 8 * H, open: 11, high: 12, low: 10, close: 11 }, // after missing candles
    ];
    const n = normalise(rows, 0.01, 4e9, { lastComplete: true });
    expect(n.report).toMatchObject({ invalid: 2, duplicates: 1, outOfOrder: 1, gaps: 1, used: 4 });
    expect(n.bars.map((b) => b.close)).toEqual([10.5, 11, 11, 11]);
    expect(n.bars[3].gapBefore).toBe(true);
    expect(n.report.problems[0]).toMatch(/high is below low/);
  });

  it("marks the newest candle as forming while its interval hasn't ended", () => {
    const rows = candles([[1, 2, 0.5, 1.5], [1.5, 2, 1, 1.8]]);
    expect(normalise(rows, 0.01, T0 + H + 1800).bars[1].complete).toBe(false);
    expect(normalise(rows, 0.01, T0 + 2 * H).bars[1].complete).toBe(true);
  });
});

describe("calendars and periods", () => {
  it("handles daylight saving through the time-zone database", () => {
    expect(tzOffset(Date.UTC(2024, 0, 15) / 1000, "Europe/London")).toBe(0);
    expect(tzOffset(Date.UTC(2024, 6, 15) / 1000, "Europe/London")).toBe(3600);
    expect(tzOffset(Date.UTC(2024, 0, 15) / 1000, "America/New_York")).toBe(-5 * 3600);
    expect(tzOffset(Date.UTC(2024, 6, 15) / 1000, "America/New_York")).toBe(-4 * 3600);
  });

  it("starts FX trading days at 17:00 New York", () => {
    const fx = { timeZone: "America/New_York", dayStartHour: 17 };
    const at = (iso: string) => Date.parse(iso) / 1000;
    // 16:59 and 17:00 New York (21:59 / 22:00 UTC in winter) are different trading days.
    expect(periodOf(at("2024-01-10T21:59:00Z"), "day", fx)).not.toBe(periodOf(at("2024-01-10T22:00:00Z"), "day", fx));
    // Sunday 17:00 New York starts the Monday trading day and the new week.
    expect(periodOf(at("2024-01-07T22:00:00Z"), "week", fx)).toBe(periodOf(at("2024-01-08T12:00:00Z"), "week", fx));
    expect(periodOf(at("2024-01-07T21:00:00Z"), "week", fx)).not.toBe(periodOf(at("2024-01-07T22:00:00Z"), "week", fx));
  });

  it("London session follows British summer time", () => {
    const london = DEFAULT_CONFIG.sessions.find((s) => s.id === "london")!;
    const at = (iso: string) => Date.parse(iso) / 1000;
    expect(sessionOccurrence(at("2024-01-15T08:00:00Z"), london)).not.toBeNull(); // 08:00 GMT
    expect(sessionOccurrence(at("2024-07-15T07:00:00Z"), london)).not.toBeNull(); // 08:00 BST
    expect(sessionOccurrence(at("2024-07-15T16:00:00Z"), london)).toBeNull(); // 17:00 BST: closed
    expect(sessionOccurrence(at("2024-01-13T10:00:00Z"), london)).toBeNull(); // Saturday
  });
});

/** Hourly candles over several UTC days with a known high/low per day. */
function days(n: number, start = T0) {
  const rows: [number, number, number, number][] = [];
  for (let d = 0; d < n; d++) for (let h = 0; h < 24; h++) {
    const base = 100 + d * 10;
    rows.push([base, base + 1 + (h === 12 ? 5 : 0), base - 1 - (h === 6 ? 3 : 0), base + 0.5]);
  }
  return candles(rows, start);
}

describe("previous period levels and opens", () => {
  it("previous day high/low/open/close come from the completed day", () => {
    const e = run(days(3));
    const lv = (t: string) => of(e, "level", (o) => o.type === t);
    expect(lv("PDH").map((o) => o.price)).toEqual([106, 116]);
    expect(lv("PDL").map((o) => o.price)).toEqual([96, 106]);
    expect(lv("PDO").map((o) => o.price)).toEqual([100, 110]);
    expect(lv("PDC").map((o) => o.price)).toEqual([100.5, 110.5]);
    // The day-1 levels end when day 3 starts (history kept).
    expect(lv("PDH")[0]).toMatchObject({ status: "completed", endTime: T0 + 2 * 86400 });
    expect(lv("DO").map((o) => o.price)).toEqual([100, 110, 120]);
  });

  it("never uses a partially loaded first period", () => {
    const e = run(days(3, T0).slice(5)); // the data starts at 05:00 on day 1
    expect(of(e, "level", (o) => o.type === "PDH").map((o) => o.price)).toEqual([116]);
    expect(of(e, "level", (o) => o.type === "DO").map((o) => o.price)).toEqual([110, 120]);
  });
});

describe("sessions", () => {
  it("builds each session's open, high, low, close and range, and completes it after it ends", () => {
    const e = run(days(2));
    const london = of(e, "session", (o) => o.type === "london");
    expect(london).toHaveLength(2);
    expect(london[0]).toMatchObject({ status: "completed", upper: 106, lower: 99, createdTime: T0 + 8 * H, endTime: T0 + 16 * H });
    expect(london[0].meta).toMatchObject({ open: 100, close: 100.5, range: 7, partial: false });
    // Day 2's London session is still running at the end of the data? No: data ends at 23:00, after 17:00.
    expect(london[1].status).toBe("completed");
    expect(of(e, "session", (o) => o.type === "overlap").length).toBe(2);
  });

  it("flags breakouts and sweeps of a completed session once", () => {
    const e = run(days(2));
    const evs = of(e, "session-event");
    // Day 2 trades far above day 1's sessions: breakouts, each reported once per session.
    expect(evs.filter((o) => o.type === "London high breakout")).toHaveLength(1);
    const keys = evs.map((o) => `${o.meta.sessionId}|${o.type}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("is not calculated on charts above one hour", () => {
    const e = run(candles(Array.from({ length: 30 }, () => [100, 101, 99, 100] as [number, number, number, number]), T0, 4 * H));
    expect(of(e, "session")).toHaveLength(0);
  });
});
