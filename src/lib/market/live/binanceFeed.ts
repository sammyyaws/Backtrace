import { BINANCE_INTERVALS } from "../providers/binance";
import { planTimeframe, timeframeSeconds, type Timeframe } from "../timeframes";
import type { Candle } from "../types";
import { LiveAggregator, nextBarTime } from "./merge";
import { browserWebSocket, type LiveListener, type WebSocketFactory } from "./types";

/**
 * Live candles straight from Binance in the browser. Used when the Data Engine isn't running (or its live
 * feed is down), so crypto charts are live either way. Timeframes Binance doesn't stream (5s, 15s, 30s,
 * 45m, 3H) are built from the largest one it does.
 *
 * Binance sends candle (kline) updates only every 2 seconds, so the stream also carries trades, which
 * move the forming candle in real time between them. Each kline update stays authoritative and replaces
 * what the trades built. Binance's market-data-only host needs no key and carries no account data.
 */
const WS_HOST = (process.env.NEXT_PUBLIC_BINANCE_WS_URL ?? "wss://data-stream.binance.vision").replace(/\/(ws|stream)?\/?$/, "");
const MAX_BACKOFF_MS = 30_000;

interface StreamMessage {
  e?: string;
  k?: { t: number; o: string; h: string; l: string; c: string; v: string; x: boolean; i: string };
  p?: string; // trade price
  q?: string; // trade quantity
  T?: number; // trade time (ms)
  data?: StreamMessage; // combined-stream envelope
}

function decode(raw: string): StreamMessage | null {
  try {
    const msg = JSON.parse(raw) as StreamMessage;
    return msg.data ?? msg;
  } catch {
    return null;
  }
}

export function parseTrade(raw: string): { price: number; quantity: number; time: number } | null {
  const msg = decode(raw);
  if (!msg || msg.e !== "aggTrade") return null;
  const price = Number(msg.p);
  const quantity = Number(msg.q);
  const time = Number(msg.T) / 1000;
  return [price, quantity, time].every(Number.isFinite) && price > 0 ? { price, quantity, time } : null;
}

export function parseKline(raw: string): { candle: Candle; closed: boolean } | null {
  const msg = decode(raw);
  if (!msg) return null;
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
  const symbol = providerSymbol.toLowerCase();
  const url = `${WS_HOST}/stream?streams=${symbol}@kline_${BINANCE_INTERVALS[plan.source]}/${symbol}@aggTrade`;
  const intradaySource = sourceSeconds > 0 && sourceSeconds < 86_400;
  /** The source-interval bar in progress: from the last kline, moved by trades since. */
  let forming: Candle | null = null;

  const emit = (part: Candle, partClosed: boolean) => {
    if (!aggregator) {
      listener.onCandle(part, partClosed);
      return;
    }
    const bar = aggregator.push(part, loadedLast());
    // The larger bar is finished when its last small bar closes.
    listener.onCandle(bar, partClosed && part.time + sourceSeconds >= bar.time + targetSeconds);
  };

  const onTrade = ({ price, quantity, time }: { price: number; quantity: number; time: number }) => {
    if (!forming) return; // wait for a kline, which gives the bar's real open
    const t = Math.floor(time);
    if (t >= forming.time && t < nextBarTime(forming.time, plan.source)) {
      forming = {
        ...forming,
        high: Math.max(forming.high, price),
        low: Math.min(forming.low, price),
        close: price,
        volume: forming.volume === undefined ? undefined : forming.volume + quantity,
      };
    } else if (intradaySource && t >= nextBarTime(forming.time, plan.source)) {
      const time0 = t - (t % sourceSeconds); // first trade of a new bar: its open
      forming = { time: time0, open: price, high: price, low: price, close: price, volume: quantity };
    } else {
      return; // a late trade for an earlier bar
    }
    emit(forming, false);
  };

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
      const raw = String(event.data);
      const trade = parseTrade(raw);
      if (trade) {
        onTrade(trade);
        return;
      }
      const parsed = parseKline(raw);
      if (!parsed) return;
      // The kline is authoritative for its bar; an older one (closing the previous bar) doesn't rewind.
      if (!forming || parsed.candle.time >= forming.time) forming = parsed.candle;
      emit(parsed.candle, parsed.closed);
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
