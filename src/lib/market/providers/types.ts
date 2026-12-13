import type { Candle, ProviderId } from "../types";
import type { Timeframe } from "../timeframes";

export interface CandleRequest {
  providerSymbol: string;
  timeframe: Timeframe;
  limit: number;
  /** Optional UTC-second bounds for progressive history loading. */
  start?: number;
  end?: number;
}

/**
 * Provider-independent market data contract (SRS §6.1).
 * Swapping providers means adding an adapter here, not touching the chart.
 */
export interface MarketDataProvider {
  id: ProviderId;
  /** Timeframes the provider serves directly; others are aggregated from these. */
  nativeTimeframes: readonly Timeframe[];
  /** Max candles per request. */
  maxLimit: number;
  /** Whether the data is real-time, delayed, or historical only (SRS §13.10). */
  dataKind: "live" | "delayed" | "historical";
  getCandles(req: CandleRequest): Promise<Candle[]>;
}
