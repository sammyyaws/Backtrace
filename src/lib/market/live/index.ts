import { marketSource, marketWsUrl } from "../source";
import type { Timeframe } from "../timeframes";
import type { Candle, Instrument } from "../types";
import { BackendLiveClient } from "./backendFeed";
import { subscribeBinance } from "./binanceFeed";
import type { LiveListener, LiveStatus } from "./types";

export type { LiveListener, LiveStatus } from "./types";
export { mergeLiveCandle, LiveAggregator, nextBarTime } from "./merge";

let client: BackendLiveClient | null = null;
function backend(): BackendLiveClient {
  client ??= new BackendLiveClient(marketWsUrl);
  return client;
}

/** How long the backend may stay offline before a Binance instrument switches to the browser's own stream. */
const FALLBACK_AFTER_MS = 8000;

/**
 * Live candles for a chart: through the Data Engine when it's in use, else straight from Binance.
 *
 * If the backend is in use but its live feed doesn't come up (feed worker not running, WebSocket not
 * reachable), Binance instruments fall back to the browser's own Binance stream, so the chart is live
 * either way. Other providers have no browser fallback and wait for the backend.
 */
export function subscribeLiveCandles(
  instrument: Instrument,
  timeframe: Timeframe,
  listener: LiveListener,
  loadedLast: () => Candle | undefined,
): () => void {
  let stop: (() => void) | null = null;
  let cancelled = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  const canFallBack = instrument.provider === "binance";

  const startDirect = () => {
    stop?.();
    stop = subscribeBinance(instrument.providerSymbol, timeframe, listener, loadedLast);
  };

  void marketSource().then((source) => {
    if (cancelled) return;
    if (source === "direct") {
      if (canFallBack) startDirect();
      else listener.onStatus?.({ state: "offline", detail: "Live data needs the SaysTicks server." });
      return;
    }
    let live = false;
    const armFallback = () => {
      if (!canFallBack || fallbackTimer || live) return;
      fallbackTimer = setTimeout(() => {
        fallbackTimer = null;
        if (!cancelled && !live) {
          startDirect();
          listener.onResync?.();
        }
      }, FALLBACK_AFTER_MS);
    };
    stop = backend().subscribe(instrument.id, timeframe, {
      onCandle: listener.onCandle,
      onResync: listener.onResync,
      onQuote: listener.onQuote,
      onStatus: (status: LiveStatus) => {
        listener.onStatus?.(status);
        live = status.state === "live";
        if (live && fallbackTimer) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        if (status.state === "offline") armFallback();
      },
    });
    armFallback(); // also covers a backend that never answers
  });

  return () => {
    cancelled = true;
    if (fallbackTimer) clearTimeout(fallbackTimer);
    stop?.();
  };
}
