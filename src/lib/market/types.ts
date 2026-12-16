/**
 * Core market data types (SRS §6.2).
 * All timestamps are UTC seconds since the Unix epoch.
 */

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** 24h market summary for an instrument (watchlist prices, SRS §3.5, instrument info §3.1.4). */
export interface Quote {
  instrumentId: string;
  last: number;
  change: number;
  /** Percent, e.g. 1.25 means +1.25%. */
  changePercent: number;
  high: number;
  low: number;
  volume?: number;
  /** Best bid and ask, when the provider streams them (Deriv). */
  bid?: number;
  ask?: number;
}

/** A live price update for the chart: last trade or mid, plus bid and ask when known. */
export interface LiveQuote {
  last: number;
  bid?: number;
  ask?: number;
  /** Unix seconds. */
  time?: number;
}

/** "synthetic": Deriv's synthetic indices (generated markets, open 24/7). */
export type AssetClass = "forex" | "commodity" | "index" | "crypto" | "stock" | "synthetic";

export type InstrumentStatus = "active" | "unavailable";

/** Instrument record (SRS §3.4, §7.3). */
export interface Instrument {
  /** Provider-qualified id, e.g. "binance:BTCUSDT", so similar symbols from different providers never collide. */
  id: string;
  symbol: string;
  /** Symbol as the provider expects it. */
  providerSymbol: string;
  name: string;
  assetClass: AssetClass;
  exchange: string;
  provider: ProviderId;
  pricePrecision: number;
  tickSize: number;
  tradingSession: string;
  status: InstrumentStatus;
}

export type ProviderId = "binance" | "deriv" | "dukascopy" | "ctrader" | "unassigned";
