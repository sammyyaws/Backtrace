/**
 * Indicator Engine — calendar periods for indicators that reset (VWAP) or use the previous period
 * (pivot points). All periods are UTC, matching the crypto data Backtrace loads today; exchange
 * session time zones can be added here later without touching the indicators.
 */

export type PeriodUnit = "day" | "week" | "month" | "year";

const DAY = 86400;

/**
 * A number that is the same for every bar inside one period and different for the next period.
 * Weeks start on Monday (ISO): 1 Jan 1970 was a Thursday, hence the +3.
 */
export function periodId(time: number, unit: PeriodUnit): number {
  switch (unit) {
    case "day":
      return Math.floor(time / DAY);
    case "week":
      return Math.floor((Math.floor(time / DAY) + 3) / 7);
    case "month": {
      const d = new Date(time * 1000);
      return d.getUTCFullYear() * 12 + d.getUTCMonth();
    }
    case "year":
      return new Date(time * 1000).getUTCFullYear();
  }
}

/**
 * "Auto" pivot period from the chart timeframe, like TradingView:
 * up to 15m -> daily pivots, below 1D -> weekly, 1D -> monthly, longer -> yearly.
 */
export function autoPivotPeriod(intervalSec: number): PeriodUnit {
  if (intervalSec <= 15 * 60) return "day";
  if (intervalSec < DAY) return "week";
  if (intervalSec < 7 * DAY) return "month";
  return "year";
}
