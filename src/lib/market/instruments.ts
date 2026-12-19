import type { AssetClass, Instrument, ProviderId } from "./types";

/**
 * The instrument catalog (SRS §3.4).
 *
 * Starts with the seed list below, so the app works without a backend. When the Django Data Engine is
 * running, catalog.ts replaces it with the backend's /api/instruments/ (every provider's symbols: Deriv
 * synthetics, forex and indices, Binance crypto, ...). Symbols a provider has stopped listing come
 * back marked unavailable rather than shown with fake data (SRS §6.3, §13.10).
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

/** The built-in list, used until (or without) the backend's catalog. */
export const SEED_INSTRUMENTS: readonly Instrument[] = [
  crypto("BTCUSDT", "Bitcoin / Tether"),
  crypto("ETHUSDT", "Ethereum / Tether"),
  crypto("SOLUSDT", "Solana / Tether"),
];

/**
 * Placeholder instruments ("unassigned:EURUSD") were listed before any forex or index provider
 * existed. Providers now list the real symbols (Deriv: deriv:frxEURUSD), so placeholders are
 * dropped wherever they still turn up (old watchlists, an older backend).
 */
export function isPlaceholderId(id: string): boolean {
  return id.startsWith("unassigned:");
}

/** Whether an instrument can be on a watchlist: live sources only (not Dukascopy's history, not placeholders). */
export function isWatchlistable(id: string): boolean {
  return !isPlaceholderId(id) && !HISTORICAL_ONLY_PROVIDERS.has(id.split(":", 1)[0]);
}

/** @deprecated The seed list; read the live catalog with allInstruments(). */
export const INSTRUMENTS = SEED_INSTRUMENTS;

export const DEFAULT_INSTRUMENT_ID = "binance:BTCUSDT";

/** Where an instrument's data comes from, as shown next to it in search results and lists. */
export const PROVIDER_LABELS: Record<string, string> = {
  binance: "Binance",
  deriv: "Deriv",
  dukascopy: "Dukascopy",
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

/**
 * Providers with history only (no live updates), offered in backtesting sessions only: the normal
 * symbol search leaves them out (their candles also need a signed-in account).
 */
export const HISTORICAL_ONLY_PROVIDERS: ReadonlySet<string> = new Set(["dukascopy"]);

/**
 * Sources a backtesting session can use: deep history from a fixed date (the backend's
 * BACKTESTING_PROVIDERS says the same). The others are shown in session setup, but disabled.
 */
export const BACKTESTING_PROVIDERS: ReadonlySet<string> = new Set(["dukascopy", "ctrader"]);

// ------------------------------------------------------------------ the live catalog

let list: Instrument[] = [...SEED_INSTRUMENTS];
let byId = new Map(list.map((i) => [i.id, i]));
let version = 0;
const listeners = new Set<() => void>();

/** Replace the catalog (the backend's list). Seed instruments it doesn't mention are kept. */
export function setCatalog(instruments: Instrument[]): void {
  instruments = instruments.filter((i) => !isPlaceholderId(i.id));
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
 * Whether a saved instrument id may be kept before the full catalog has loaded: known now, or from a
 * provider whose symbols arrive with the backend's catalog.
 */
export function isKnownInstrumentId(id: string): boolean {
  return byId.has(id) || /^(binance|deriv|dukascopy|ctrader):[\w.\-]+$/.test(id);
}

// ------------------------------------------------------------------ search

export interface SearchOptions {
  assetClass?: AssetClass | null;
  /** Only this data source (deriv, dukascopy, binance, ...). */
  provider?: string | null;
  /** Backtesting session setup: only the sources in BACKTESTING_PROVIDERS. */
  backtesting?: boolean;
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
 * instruments with data before those without.
 */
export function searchInstruments(query: string, options: SearchOptions = {}): Instrument[] {
  const q = query.trim().toLowerCase();
  const { assetClass, provider, exclude, limit = 100, backtesting = false } = options;
  const skip = exclude ? new Set(exclude) : null;

  const hits: { i: Instrument; s: number; order: number }[] = [];
  list.forEach((i, order) => {
    if (skip?.has(i.id)) return;
    if (assetClass && i.assetClass !== assetClass) return;
    if (provider && i.provider !== provider) return;
    if (backtesting ? !BACKTESTING_PROVIDERS.has(i.provider) : HISTORICAL_ONLY_PROVIDERS.has(i.provider)) return;
    const s = q ? score(i, q) : 0;
    if (s >= 0) hits.push({ i, s, order });
  });
  hits.sort((a, b) => Number(a.i.status !== "active") - Number(b.i.status !== "active") || a.s - b.s || a.order - b.order);
  return hits.slice(0, limit).map((h) => h.i);
}

/** Whether any provider's own symbols (Deriv, ...) have loaded, beyond the built-in crypto list. */
export function hasProviderCatalog(): boolean {
  return list.length > SEED_INSTRUMENTS.length || list.some((i) => !SEED_INSTRUMENTS.some((s) => s.id === i.id));
}

/** Data sources present in the catalog, ordered by name (for the search's Source filter). With
 * `backtesting`, every source is listed (session setup shows the ones it can't use, disabled). */
export function catalogProviders(backtesting = false): string[] {
  const present = new Set(
    list.filter((i) => i.provider !== "unassigned" && (backtesting || !HISTORICAL_ONLY_PROVIDERS.has(i.provider))).map((i) => i.provider),
  );
  return [...present].sort((a, b) => providerLabel(a).localeCompare(providerLabel(b)));
}

/** Asset classes present in the catalog, in display order (for the search filter chips). */
export function catalogAssetClasses(backtesting = false): AssetClass[] {
  const present = new Set(list.filter((i) => !backtesting || BACKTESTING_PROVIDERS.has(i.provider)).map((i) => i.assetClass));
  return (Object.keys(ASSET_CLASS_LABELS) as AssetClass[]).filter((c) => present.has(c));
}
