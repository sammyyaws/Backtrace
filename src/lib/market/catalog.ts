import { API_URL } from "@/lib/auth/api";
import { setCatalog } from "./instruments";
import { marketSource, onBackendAvailable } from "./source";
import type { AssetClass, Instrument, InstrumentStatus } from "./types";

/**
 * Loads the backend's instrument catalog (/api/instruments/: every provider's symbols) into the
 * search bars and watchlists.
 *
 * The last catalog is kept in localStorage, so a reload shows the same symbols at once; the backend's
 * answer then replaces it. Without a backend (direct mode) the seed list stays.
 */

const CACHE_KEY = "saysticks:catalog:v1";
const TIMEOUT_MS = 5000;
const ASSET_CLASSES: readonly AssetClass[] = ["forex", "commodity", "index", "crypto", "stock", "synthetic"];

/** Keep only well-formed rows: a bad row is dropped rather than breaking the search. */
export function parseCatalog(raw: unknown): Instrument[] {
  if (!Array.isArray(raw)) return [];
  const out: Instrument[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r.id !== "string" || typeof r.symbol !== "string" || typeof r.provider !== "string") continue;
    if (r.provider === "unassigned") continue; // old placeholders (see isPlaceholderId)
    const assetClass = ASSET_CLASSES.includes(r.assetClass as AssetClass) ? (r.assetClass as AssetClass) : null;
    if (!assetClass) continue;
    const precision = typeof r.pricePrecision === "number" && r.pricePrecision >= 0 ? Math.min(10, r.pricePrecision) : 2;
    out.push({
      id: r.id,
      symbol: r.symbol,
      providerSymbol: typeof r.providerSymbol === "string" ? r.providerSymbol : r.symbol,
      name: typeof r.name === "string" ? r.name : r.symbol,
      assetClass,
      exchange: typeof r.exchange === "string" ? r.exchange : "",
      provider: r.provider as Instrument["provider"],
      pricePrecision: precision,
      tickSize: typeof r.tickSize === "number" && r.tickSize > 0 ? r.tickSize : 1 / 10 ** precision,
      tradingSession: typeof r.tradingSession === "string" ? r.tradingSession : "",
      status: (r.status === "active" ? "active" : "unavailable") as InstrumentStatus,
    });
  }
  return out;
}

function readCache(): Instrument[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(CACHE_KEY) : null;
    return raw ? parseCatalog(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function writeCache(instruments: Instrument[]): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(instruments));
  } catch {
    // storage full or blocked: the catalog still works for this page load
  }
}

async function fetchCatalog(): Promise<Instrument[] | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/instruments/`, { headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal });
    if (!res.ok) return null;
    const instruments = parseCatalog(await res.json());
    return instruments.length > 0 ? instruments : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let loading: Promise<void> | null = null;

/** Load the catalog once per page (later calls share the first). Never throws. */
export function loadCatalog(): Promise<void> {
  loading ??= (async () => {
    const cached = readCache();
    if (cached.length > 0) setCatalog(cached);
    if ((await marketSource()) !== "backend") {
      // Without the backend only the browser's own providers work: back to the seed list, until the
      // backend answers (it may still be starting).
      if (cached.length > 0) setCatalog([]);
      const stop = onBackendAvailable(() => {
        stop();
        void fetchCatalog().then((fresh) => {
          if (fresh) {
            setCatalog(fresh);
            writeCache(fresh);
          }
        });
      });
      return;
    }
    const fresh = await fetchCatalog();
    if (fresh) {
      setCatalog(fresh);
      writeCache(fresh);
    }
  })();
  return loading;
}

/** Tests: forget the loaded catalog. */
export function resetCatalogLoader(): void {
  loading = null;
}
