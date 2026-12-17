import { API_URL } from "@/lib/auth/api";

/**
 * Where market data comes from.
 *
 * - "backend": the Django Data Engine (backend branch). History from /api/market-data/, live updates
 *   from its WebSocket. Every provider the backend knows (Binance, and Deriv/cTrader as they are added)
 *   works through it.
 * - "direct": the browser talks to Binance itself. Crypto only; used when no backend is running.
 *
 * NEXT_PUBLIC_MARKET_SOURCE=backend|direct forces one. Unset ("auto"), the app asks the backend once
 * and uses it when it answers, so the same build works with or without the backend.
 */
export type MarketSource = "backend" | "direct";

const CONFIGURED = process.env.NEXT_PUBLIC_MARKET_SOURCE as MarketSource | "auto" | undefined;
const PROBE_TIMEOUT_MS = 3000;

let resolved: Promise<MarketSource> | null = null;

/**
 * A backend that wasn't answering yet (still starting, or briefly down) is asked again for a while,
 * so a page opened too early switches to it instead of staying on browser-only data.
 */
const RETRY_MS = 10_000;
const RETRIES = 18; // three minutes
const backendListeners = new Set<() => void>();
let retrying = false;

function retryProbe(attempt = 1): void {
  if (attempt > RETRIES) {
    retrying = false;
    return;
  }
  setTimeout(async () => {
    if ((await probe()) === "backend") {
      retrying = false;
      resolved = Promise.resolve("backend");
      for (const listener of backendListeners) listener();
      return;
    }
    retryProbe(attempt + 1);
  }, RETRY_MS);
}

/** Called once if the backend becomes reachable after the page decided it wasn't. */
export function onBackendAvailable(listener: () => void): () => void {
  backendListeners.add(listener);
  return () => backendListeners.delete(listener);
}

async function probe(): Promise<MarketSource> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/market-data/timeframes`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) return "direct";
    const body = (await res.json()) as { timeframes?: unknown };
    return Array.isArray(body.timeframes) ? "backend" : "direct";
  } catch {
    return "direct";
  } finally {
    clearTimeout(timer);
  }
}

/** The market data source for this page load (decided once, then reused). */
export function marketSource(): Promise<MarketSource> {
  if (CONFIGURED === "backend" || CONFIGURED === "direct") return Promise.resolve(CONFIGURED);
  if (!resolved) {
    resolved = probe();
    void resolved.then((source) => {
      if (source === "direct" && !retrying && typeof window !== "undefined") {
        retrying = true;
        retryProbe();
      }
    });
  }
  return resolved;
}

/** Tests: forget the decision. */
export function resetMarketSource(): void {
  resolved = null;
}

/**
 * The backend's live market-data WebSocket. Next.js rewrites don't forward WebSockets, so in development
 * set NEXT_PUBLIC_MARKET_WS_URL to the Django server (ws://localhost:8000/ws/market-data/). Unset, the
 * page's own host is used, which works when a reverse proxy sends /ws/ to Django.
 */
export function marketWsUrl(): string | null {
  const configured = process.env.NEXT_PUBLIC_MARKET_WS_URL;
  if (configured) return configured;
  if (typeof window === "undefined") return null;
  const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${window.location.host}/ws/market-data/`;
}
