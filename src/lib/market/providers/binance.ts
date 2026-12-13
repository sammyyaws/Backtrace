import type { Candle } from "../types";
import type { Timeframe } from "../timeframes";
import type { CandleRequest, MarketDataProvider } from "./types";

/**
 * Binance public REST klines — crypto only.
 * Temporary direct-from-browser source until the Django market-data API (SRS §8.7) exists.
 * Licensing for any commercial use must be checked first (SRS §6.4).
 */
const BASE_URL = process.env.NEXT_PUBLIC_BINANCE_API_URL ?? "https://api.binance.com/api/v3";

const INTERVALS: Partial<Record<Timeframe, string>> = {
  "1s": "1s",
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1H": "1h", "2H": "2h", "4H": "4h",
  "1D": "1d", "1W": "1w", "1M": "1M",
};

type Kline = [number, string, string, string, string, string, ...unknown[]];

export const binanceProvider: MarketDataProvider = {
  id: "binance",
  nativeTimeframes: Object.keys(INTERVALS) as Timeframe[],
  maxLimit: 1000,
  dataKind: "live",

  async getCandles({ providerSymbol, timeframe, limit, start, end }: CandleRequest): Promise<Candle[]> {
    const interval = INTERVALS[timeframe];
    if (!interval) throw new Error(`Binance does not serve ${timeframe}`);

    const params = new URLSearchParams({ symbol: providerSymbol, interval, limit: String(limit) });
    if (start !== undefined) params.set("startTime", String(start * 1000));
    if (end !== undefined) params.set("endTime", String(end * 1000));

    const res = await fetch(`${BASE_URL}/klines?${params}`);
    if (!res.ok) throw new Error(`Binance request failed (${res.status})`);

    const rows = (await res.json()) as Kline[];
    return rows.map(([openTime, open, high, low, close, volume]) => ({
      time: Math.floor(openTime / 1000),
      open: Number(open),
      high: Number(high),
      low: Number(low),
      close: Number(close),
      volume: Number(volume),
    }));
  },
};
