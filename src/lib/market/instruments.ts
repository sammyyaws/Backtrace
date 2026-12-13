import type { Instrument } from "./types";

/**
 * Seed instrument list (SRS §3.4). Will move to the backend /api/instruments/.
 * Forex, indices and gold have no data provider yet, so they are marked unavailable
 * rather than shown with fake data (SRS §6.3, §13.10).
 */
const crypto = (symbol: string, name: string, precision = 2): Instrument => ({
  id: `binance:${symbol}`,
  symbol: symbol.replace(/USDT$/, "USD"),
  providerSymbol: symbol,
  name,
  assetClass: "crypto",
  exchange: "Binance",
  provider: "binance",
  pricePrecision: precision,
  tickSize: 1 / 10 ** precision,
  tradingSession: "24x7",
  status: "active",
});

const pending = (
  symbol: string,
  name: string,
  assetClass: Instrument["assetClass"],
  precision: number,
): Instrument => ({
  id: `unassigned:${symbol}`,
  symbol,
  providerSymbol: symbol,
  name,
  assetClass,
  exchange: "—",
  provider: "unassigned",
  pricePrecision: precision,
  tickSize: 1 / 10 ** precision,
  tradingSession: assetClass === "forex" ? "24x5" : "exchange",
  status: "unavailable",
});

export const INSTRUMENTS: Instrument[] = [
  crypto("BTCUSDT", "Bitcoin / Tether"),
  crypto("ETHUSDT", "Ethereum / Tether"),
  crypto("SOLUSDT", "Solana / Tether"),
  pending("XAUUSD", "Gold / US Dollar", "commodity", 2),
  pending("EURUSD", "Euro / US Dollar", "forex", 5),
  pending("GBPUSD", "British Pound / US Dollar", "forex", 5),
  pending("USDJPY", "US Dollar / Japanese Yen", "forex", 3),
  pending("AUDUSD", "Australian Dollar / US Dollar", "forex", 5),
  pending("NAS100", "Nasdaq 100", "index", 2),
  pending("US30", "Dow Jones 30", "index", 2),
  pending("SPX500", "S&P 500", "index", 2),
];

export const DEFAULT_INSTRUMENT_ID = "binance:BTCUSDT";

export function getInstrument(id: string): Instrument | undefined {
  return INSTRUMENTS.find((i) => i.id === id);
}

export function searchInstruments(query: string): Instrument[] {
  const q = query.trim().toLowerCase();
  if (!q) return INSTRUMENTS;
  return INSTRUMENTS.filter(
    (i) => i.symbol.toLowerCase().includes(q) || i.name.toLowerCase().includes(q),
  );
}
