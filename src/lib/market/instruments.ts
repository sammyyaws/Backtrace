import type { AssetClass, Instrument, ProviderId } from "./types";

/**
 * The instrument catalog (SRS §3.4).
 *
 * Starts with the seed list below, so the app works without a backend. When the Django Data Engine is
 * running, catalog.ts replaces it with the backend's /api/instruments/ (every provider's symbols: Deriv
 * synthetics, forex and indices, Binance crypto, ...). Instruments without a data provider yet are
 * marked unavailable rather than shown with fake data (SRS §6.3, §13.10).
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

const pending = (symbol: string, name: string, assetClass: AssetClass, precision: number): Instrument => ({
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

/** The built-in list, used until (or without) the backend's catalog. */
export const SEED_INSTRUMENTS: readonly Instrument[] = [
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

/** @deprecated The seed list; read the live catalog with allInstruments(). */
export const INSTRUMENTS = SEED_INSTRUMENTS;

export const DEFAULT_INSTRUMENT_ID = "binance:BTCUSDT";

/** Where an instrument's data comes from, as shown next to it in search results and lists. */
export const PROVIDER_LABELS: Record<string, string> = {
  binance: "Binance",
  deriv: "Deriv",
  ctrader: "cTrader",
  unassigned: "No source yet",
};

export const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  forex: "Forex",
  index: "Indices",
  synthetic: "Synthetics",
  commodity: "Commodities",
  crypto: "Crypto",
  stock: "Stocks",
};

export function providerLabel(provider: ProviderId | string): string {
  return PROVIDER_LABELS[provider] ?? provider;
}

// ------------------------------------------------------------------ the live catalog

let list: Instrument[] = [...SEED_INSTRUMENTS];
let byId = new Map(list.map((i) => [i.id, i]));
let version = 0;
const listeners = new Set<() => void>();

/** Replace the catalog (the backend's list). Seed instruments it doesn't mention are kept. */
export function setCatalog(instruments: Instrument[]): void {
  const incoming = new Map(instruments.map((i) => [i.id, i]));
  const seeds = SEED_INSTRUMENTS.filter((i) => !incoming.has(i.id));
  list = [...instruments, ...seeds];
  byId = new Map(list.map((i) => [i.id, i]));
  version += 1;
  for (const listener of listeners) listener();
}

/** Tests: back to the seed list. */
export function resetCatalog(): void {
  list = [...SEED_INSTRUMENTS];
  byId = new Map(list.map((i) => [i.id, i]));
  version += 1;
}

export function subscribeCatalog(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Changes whenever the catalog does (for useSyncExternalStore). */
export function catalogVersion(): number {
  return version;
}

export function allInstruments(): readonly Instrument[] {
  return list;
}

export function getInstrument(id: string): Instrument | undefined {
  return byId.get(id);
}

/**
 * The instrument to show for a saved id. A placeholder ("unassigned:EURUSD", from the seed watchlist)
 * stands for the first provider listing of the same symbol once one exists, so old watchlists get data.
 */
export function resolveInstrument(id: string): Instrument | undefined {
  const instrument = byId.get(id);
  if (!instrument || instrument.provider !== "unassigned") return instrument;
  return list.find((i) => i.symbol === instrument.symbol && i.provider !== "unassigned" && i.status === "active") ?? instrument;
}

/**
 * Whether a saved instrument id may be kept before the full catalog has loaded: known now, or from a
 * provider whose symbols arrive with the backend's catalog.
 */
export function isKnownInstrumentId(id: string): boolean {
  return byId.has(id) || /^(binance|deriv|ctrader):[\w.\-]+$/.test(id);
}

// ------------------------------------------------------------------ search

export interface SearchOptions {
  assetClass?: AssetClass | null;
  /** Leave out these ids (e.g. what a watchlist already holds). */
  exclude?: readonly string[];
  limit?: number;
}

/** 0 exact symbol, 1 symbol prefix, 2 a word of the name starts with the query, 3 contains it. */
function score(i: Instrument, q: string): number {
  const symbol = i.symbol.toLowerCase();
  const providerSymbol = i.providerSymbol.toLowerCase();
  const name = i.name.toLowerCase();
  if (symbol === q || providerSymbol === q) return 0;
  if (symbol.startsWith(q) || providerSymbol.startsWith(q)) return 1;
  if (name.startsWith(q) || name.split(/[\s/()\-]+/).some((w) => w.startsWith(q))) return 2;
  if (symbol.includes(q) || providerSymbol.includes(q) || name.includes(q)) return 3;
  // Several words ("vol 75"): every one must appear somewhere.
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => symbol.includes(w) || name.includes(w))) return 4;
  return -1;
}

/**
 * Filter the catalog as the user types: symbol, provider symbol or name, best matches first,
 * instruments with data before those without. A placeholder ("unassigned:EURUSD") is hidden once a
 * provider lists the same symbol.
 */
export function searchInstruments(query: string, options: SearchOptions = {}): Instrument[] {
  const q = query.trim().toLowerCase();
  const { assetClass, exclude, limit = 100 } = options;
  const skip = exclude ? new Set(exclude) : null;
  const listed = new Set(list.filter((i) => i.provider !== "unassigned").map((i) => i.symbol));

  const hits: { i: Instrument; s: number; order: number }[] = [];
  list.forEach((i, order) => {
    if (skip?.has(i.id)) return;
    if (assetClass && i.assetClass !== assetClass) return;
    if (i.provider === "unassigned" && listed.has(i.symbol)) return;
    const s = q ? score(i, q) : 0;
    if (s >= 0) hits.push({ i, s, order });
  });
  hits.sort((a, b) => Number(a.i.status !== "active") - Number(b.i.status !== "active") || a.s - b.s || a.order - b.order);
  return hits.slice(0, limit).map((h) => h.i);
}

/** Asset classes present in the catalog, in display order (for the search filter chips). */
export function catalogAssetClasses(): AssetClass[] {
  const present = new Set(list.filter((i) => i.provider !== "unassigned" || i.status === "active").map((i) => i.assetClass));
  return (Object.keys(ASSET_CLASS_LABELS) as AssetClass[]).filter((c) => present.has(c));
}
