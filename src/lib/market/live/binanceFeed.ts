import { BINANCE_INTERVALS } from "../providers/binance";
import { planTimeframe, timeframeSeconds, type Timeframe } from "../timeframes";
import type { Candle } from "../types";
import { LiveAggregator } from "./merge";
import { browserWebSocket, type LiveListener, type WebSocketFactory } from "./types";

/**
 * Live candles straight from Binance's public kline stream, in the browser. Used when the Data Engine
 * isn't running (or its live feed is down), so crypto charts are live either way. Timeframes Binance
 * doesn't stream (5s, 15s, 30s, 45m, 3H) are built from the largest one it does.
 *
 * Binance's market-data-only stream host needs no key and carries no account data.
 */
const WS_BASE = (process.env.NEXT_PUBLIC_BINANCE_WS_URL ?? "wss://data-stream.binance.vision/ws").replace(/\/$/, "");
const MAX_BACKOFF_MS = 30_000;

interface KlineMessage {
  e?: string;
  k?: { t: number; o: string; h: string; l: string; c: string; v: string; x: boolean; i: string };
}

export function parseKline(raw: string): { candle: Candle; closed: boolean } | null {
  let msg: KlineMessage;
  try {
    msg = JSON.parse(raw) as KlineMessage;
  } catch {
    return null;
  }
  const k = msg.k;
  if (msg.e !== "kline" || !k) return null;
  const candle = {
    time: Math.floor(k.t / 1000),
    open: Number(k.o),
    high: Number(k.h),
    low: Number(k.l),
    close: Number(k.c),
    volume: Number(k.v),
  };
  if (![candle.open, candle.high, candle.low, candle.close].every(Number.isFinite)) return null;
  if (!Number.isFinite(candle.volume)) delete (candle as Partial<Candle>).volume;
  return { candle, closed: k.x };
}

/**
 * Stream one symbol and timeframe. `loadedLast` returns the newest loaded bar, used to continue a larger
 * bar that began before streaming started. Returns a function that stops the stream.
 */
export function subscribeBinance(
  providerSymbol: string,
  timeframe: Timeframe,
  listener: LiveListener,
  loadedLast: () => Candle | undefined = () => undefined,
  open: WebSocketFactory = browserWebSocket,
): () => void {
  const plan = planTimeframe(timeframe, Object.keys(BINANCE_INTERVALS) as Timeframe[]);
  if (!plan) {
    listener.onStatus?.({ state: "offline", via: "binance", provider: "binance", detail: `${timeframe} isn't streamed by Binance.` });
    return () => {};
  }
  const aggregator = plan.factor > 1 ? new LiveAggregator(timeframe) : null;
  const sourceSeconds = timeframeSeconds(plan.source) ?? 0;
  const targetSeconds = timeframeSeconds(timeframe) ?? 0;
  const url = `${WS_BASE}/${providerSymbol.toLowerCase()}@kline_${BINANCE_INTERVALS[plan.source]}`;

  let ws: WebSocket | null = null;
  let stopped = false;
  let connectedBefore = false;
  let backoff = 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (stopped) return;
    listener.onStatus?.({ state: "connecting", via: "binance", provider: "binance" });
    try {
      ws = open(url);
    } catch {
      retry();
      return;
    }
    const socket = ws;
    socket.onopen = () => {
      backoff = 1000;
      listener.onStatus?.({ state: "live", via: "binance", provider: "binance" });
      if (connectedBefore) listener.onResync?.();
      connectedBefore = true;
    };
    socket.onmessage = (event) => {
      const parsed = parseKline(String(event.data));
      if (!parsed) return;
      if (!aggregator) {
        listener.onCandle(parsed.candle, parsed.closed);
        return;
      }
      const bar = aggregator.push(parsed.candle, loadedLast());
      // The larger bar is finished when its last small bar closes.
      const closed = parsed.closed && parsed.candle.time + sourceSeconds >= bar.time + targetSeconds;
      listener.onCandle(bar, closed);
    };
    socket.onclose = () => {
      if (stopped || ws !== socket) return;
      ws = null;
      listener.onStatus?.({ state: "offline", via: "binance", provider: "binance", detail: "Reconnecting…" });
      retry();
    };
  };

  const retry = () => {
    if (stopped || timer) return;
    const delay = backoff;
    backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    timer = setTimeout(() => {
      timer = null;
      connect();
    }, delay);
  };

  connect();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    const socket = ws;
    ws = null;
    socket?.close();
  };
}
