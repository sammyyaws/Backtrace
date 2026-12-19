import { API_URL } from "@/lib/auth/api";
import type { Timeframe } from "../timeframes";
import type { Candle, Quote } from "../types";

/**
 * The Django Data Engine's REST API (backend branch, docs/DATA_ENGINE.md). The backend chooses the
 * provider, serves stored history first and aggregates timeframes itself, so nothing is planned here.
 */

interface CandlesResponse {
  candles: Candle[];
  provider?: string;
  partial?: boolean;
  simulated?: boolean;
}

interface BackendQuote {
  last: number | null;
  change: number | null;
  changePercent: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  bid?: number | null;
  ask?: number | null;
}

async function getJson<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { headers: { Accept: "application/json" }, credentials: "include", cache: "no-store" });
  } catch {
    throw new Error("The market data server can't be reached.");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // not JSON (e.g. a proxy error page)
  }
  if (!res.ok) {
    const detail = (body as { detail?: unknown } | null)?.detail;
    throw new Error(typeof detail === "string" ? detail : `Market data request failed (${res.status})`);
  }
  return body as T;
}

export async function backendCandles(
  instrumentId: string,
  timeframe: Timeframe,
  limit: number,
  start?: number,
  /** Only bars opening before this time (an older page when scrolling back). */
  before?: number,
): Promise<CandlesResponse> {
  const params = new URLSearchParams({ timeframe, limit: String(limit) });
  if (start !== undefined) params.set("start", String(Math.max(0, Math.floor(start))));
  if (before !== undefined) params.set("before", String(Math.max(1, Math.floor(before))));
  return getJson<CandlesResponse>(`/market-data/${instrumentId}/candles?${params}`);
}

/** Quotes keyed by instrument id. Entries without a usable price are dropped, never guessed. */
export async function backendQuotes(instrumentIds: string[]): Promise<Record<string, Quote>> {
  if (instrumentIds.length === 0) return {};
  const params = new URLSearchParams({ instruments: instrumentIds.join(",") });
  const { quotes } = await getJson<{ quotes: Record<string, BackendQuote> }>(`/market-data/quotes?${params}`);
  const out: Record<string, Quote> = {};
  for (const [instrumentId, q] of Object.entries(quotes ?? {})) {
    const { last, change, changePercent, high, low, volume, bid, ask } = q;
    if ([last, change, changePercent, high, low].every((n) => typeof n === "number" && Number.isFinite(n))) {
      out[instrumentId] = {
        instrumentId,
        last: last!,
        change: change!,
        changePercent: changePercent!,
        high: high!,
        low: low!,
        volume: typeof volume === "number" ? volume : undefined,
        bid: typeof bid === "number" && Number.isFinite(bid) ? bid : undefined,
        ask: typeof ask === "number" && Number.isFinite(ask) ? ask : undefined,
      };
    }
  }
  return out;
}
