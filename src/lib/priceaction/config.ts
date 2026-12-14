/**
 * Price Action Engine — every detection parameter in one place (Price Action SRS §21.1).
 *
 * Version 1 uses fixed defaults (SRS §1.2). Detectors receive a `PriceActionConfig` object and never
 * read these constants directly, so user-adjustable settings, profiles and presets (SRS §21.2) can
 * later be added by passing a different config — without touching any algorithm (SRS §21.3).
 *
 * Distances based on "average range" use the simple average of (high − low) over the last
 * AVG_RANGE_LENGTH completed candles: a volatility yardstick that works on any instrument or timeframe.
 */

export interface SessionDef {
  id: "asia" | "london" | "newyork";
  name: string;
  /** IANA time zone the hours are given in. Daylight saving is handled by the time zone (SRS §14.5). */
  timeZone: string;
  /** Local start and end, "HH:MM", end exclusive. Must not cross local midnight. */
  start: string;
  end: string;
  /** Only Monday–Friday (local), as these are FX market sessions. */
  weekdaysOnly: boolean;
}

/** How a market's trading day is counted (SRS §13.5 "configured market timezone", "trading-day boundaries"). */
export interface MarketCalendar {
  timeZone: string;
  /** Local hour at which a new trading day starts (0 = midnight; FX days roll at 17:00 New York). */
  dayStartHour: number;
}

export interface PriceActionConfig {
  swings: {
    /** Candles that must be lower (swing high) / higher (swing low) on each side. SRS §5.2: 3. */
    internalLength: number;
    /** Larger swings for external (major) structure (SRS §4.7: internal and external are separate). */
    externalLength: number;
    /** Two swings closer than this fraction of price are "equal" (SRS §8.3: 0.05%). */
    equalTolerance: number;
  };
  /** Bars used for the average-range yardstick. */
  avgRangeLength: number;
  /** A gap between candles longer than this many intervals counts as missing candles (SRS §3.2-5). */
  gapFactor: number;
  fvg: {
    /** Fraction of the gap that must be filled to count as fully mitigated (SRS §9.5: 100%). */
    fullMitigation: number;
  };
  orderBlocks: {
    /** How far back from the breakout candle to look for the opposing candle. */
    lookback: number;
    /** Minimum move from the order block to the breakout close, in average ranges. */
    minDisplacement: number;
    /** Penetration (fraction of the zone) that counts as partially mitigated. */
    partialMitigation: number;
  };
  supplyDemand: {
    /** Maximum candles in the base (SRS §11.6). */
    maxBaseCandles: number;
    /** A base candle's range may be at most this many average ranges. */
    baseCandleRange: number;
    /** The whole base may span at most this many average ranges (consolidation range). */
    consolidationRange: number;
    /** The departure candle's body must be at least this many average ranges. */
    departureBody: number;
    /** The departure close must be at least this far beyond the base, in average ranges. */
    minDeparture: number;
    partialMitigation: number;
  };
  supportResistance: {
    /** Swings within this fraction of price belong to the same level. */
    tolerance: number;
    /** Swings needed before a level exists. */
    minSwings: number;
    /** How many recent unclustered swings are kept to find new levels. */
    candidateMemory: number;
    /** Minimum bars between two counted touches of a level (stops one candle cluster counting many times). */
    touchSpacing: number;
  };
  patterns: {
    /** Doji: body at most this fraction of the range. */
    dojiBody: number;
    /** Dragonfly/gravestone: the short shadow at most this fraction, the long one at least `longShadow`. */
    shortShadow: number;
    longShadow: number;
    /** Hammer / shooting star: shadow at least this multiple of the body, body at most `smallBody`. */
    hammerShadow: number;
    smallBody: number;
    /** Spinning top: body at most this fraction, each shadow at least `spinShadow`. */
    spinBody: number;
    spinShadow: number;
    /** Marubozu: body at least this fraction of the range. */
    marubozuBody: number;
    /** "Long" candle body (stars, harami, piercing): at least this fraction of its range. */
    longBody: number;
    /** Tweezers: highs/lows within this fraction of price. */
    tweezerTolerance: number;
  };
  sessions: SessionDef[];
  /** Trading calendar per asset class (crypto runs 24/7 on UTC days). */
  calendars: Record<string, MarketCalendar>;
}

export const DEFAULT_CONFIG: PriceActionConfig = {
  swings: { internalLength: 3, externalLength: 10, equalTolerance: 0.0005 },
  avgRangeLength: 14,
  gapFactor: 1.5,
  fvg: { fullMitigation: 1 },
  orderBlocks: { lookback: 20, minDisplacement: 1.5, partialMitigation: 0.5 },
  supplyDemand: { maxBaseCandles: 3, baseCandleRange: 0.8, consolidationRange: 1.5, departureBody: 1.5, minDeparture: 1, partialMitigation: 0.5 },
  supportResistance: { tolerance: 0.001, minSwings: 2, candidateMemory: 50, touchSpacing: 5 },
  patterns: {
    dojiBody: 0.1,
    shortShadow: 0.1,
    longShadow: 0.6,
    hammerShadow: 2,
    smallBody: 0.35,
    spinBody: 0.3,
    spinShadow: 0.25,
    marubozuBody: 0.95,
    longBody: 0.5,
    tweezerTolerance: 0.0005,
  },
  // Common FX session hours in each centre's own local time.
  sessions: [
    { id: "asia", name: "Asian", timeZone: "Asia/Tokyo", start: "09:00", end: "18:00", weekdaysOnly: true },
    { id: "london", name: "London", timeZone: "Europe/London", start: "08:00", end: "17:00", weekdaysOnly: true },
    { id: "newyork", name: "New York", timeZone: "America/New_York", start: "08:00", end: "17:00", weekdaysOnly: true },
  ],
  calendars: {
    crypto: { timeZone: "UTC", dayStartHour: 0 },
    forex: { timeZone: "America/New_York", dayStartHour: 17 },
    commodities: { timeZone: "America/New_York", dayStartHour: 17 },
    indices: { timeZone: "America/New_York", dayStartHour: 0 },
    stocks: { timeZone: "America/New_York", dayStartHour: 0 },
    default: { timeZone: "UTC", dayStartHour: 0 },
  },
};

/** Calendar for an asset class (unknown classes use UTC days). */
export const calendarFor = (cfg: PriceActionConfig, assetClass: string): MarketCalendar => cfg.calendars[assetClass] ?? cfg.calendars.default;
