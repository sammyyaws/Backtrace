import type { Candle, Quote } from "../types";
import type { Timeframe } from "../timeframes";
import type { CandleRequest, MarketDataProvider } from "./types";

/**
 * Binance public REST klines — crypto only.
 * Temporary direct-from-browser source until the Django market-data API (SRS §8.7) exists.
 * Licensing for any commercial use must be checked first (SRS §6.4).
 */
const BASE_URL = process.env.NEXT_PUBLIC_BINANCE_API_URL ?? "https://api.binance.com/api/v3";

export const BINANCE_INTERVALS: Partial<Record<Timeframe, string>> = {
  "1s": "1s",
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1H": "1h", "2H": "2h", "4H": "4h",
  "1D": "1d", "1W": "1w", "1M": "1M",
};

interface Ticker24h {
  symbol: string;
  lastPrice: string;
  priceChange: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
}

/** Map Binance 24h tickers to quotes; rows with non-numeric prices are dropped, never guessed. */
export function parseTickers(rows: Ticker24h[]): Map<string, Omit<Quote, "instrumentId">> {
  const out = new Map<string, Omit<Quote, "instrumentId">>();
  for (const r of rows) {
    const quote = {
      last: Number(r.lastPrice),
      change: Number(r.priceChange),
      changePercent: Number(r.priceChangePercent),
      high: Number(r.highPrice),
      low: Number(r.lowPrice),
      volume: Number(r.volume),
    };
    if ([quote.last, quote.change, quote.changePercent, quote.high, quote.low].every(Number.isFinite)) {
      out.set(r.symbol, { ...quote, volume: Number.isFinite(quote.volume) ? quote.volume : undefined });
    }
  }
  return out;
}

type Kline = [number, string, string, string, string, string, ...unknown[]];

export const binanceProvider: MarketDataProvider = {
  id: "binance",
  nativeTimeframes: Object.keys(BINANCE_INTERVALS) as Timeframe[],
  maxLimit: 1000,
  dataKind: "live",

  async getCandles({ providerSymbol, timeframe, limit, start, end }: CandleRequest): Promise<Candle[]> {
    const interval = BINANCE_INTERVALS[timeframe];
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

  async getQuotes(providerSymbols: string[]) {
    if (providerSymbols.length === 0) return new Map();
    const params = new URLSearchParams({ symbols: JSON.stringify(providerSymbols) });
    const res = await fetch(`${BASE_URL}/ticker/24hr?${params}`);
    if (!res.ok) throw new Error(`Binance request failed (${res.status})`);
    return parseTickers((await res.json()) as Ticker24h[]);
  },
};
