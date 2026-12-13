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

export type AssetClass = "forex" | "commodity" | "index" | "crypto" | "stock";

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

export type ProviderId = "binance" | "unassigned";

export type ChartType = "candlestick" | "bar" | "line" | "heikinAshi";
