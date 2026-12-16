import type { Candle, LiveQuote } from "../types";
import { browserWebSocket, type LiveListener, type LiveStatus, type WebSocketFactory } from "./types";

/**
 * Client for the Data Engine's WebSocket (ws/market-data/, protocol in the backend's docs/DATA_ENGINE.md).
 *
 * One connection per page, shared by every chart: each (instrument, timeframe) is subscribed once
 * however many listeners want it, and unsubscribed when the last one leaves. Reconnects with backoff,
 * resubscribes, and asks listeners to reload history after a gap. The server sends a heartbeat every
 * 20 s; a connection silent for 45 s is treated as dead and replaced.
 */

const OPEN = 1; // WebSocket.OPEN
const SILENCE_MS = 45_000;
const MAX_BACKOFF_MS = 30_000;
const IDLE_CLOSE_MS = 5_000;

interface ServerMessage {
  type: string;
  instrument?: string;
  timeframe?: string;
  provider?: string;
  status?: string;
  detail?: string;
  live?: boolean;
  candle?: Candle;
  quote?: Record<string, unknown>;
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** A server quote ({last, bid, ask, time, ...}) as a LiveQuote, or null without a usable price. */
export function parseLiveQuote(raw: Record<string, unknown> | undefined): LiveQuote | null {
  if (!raw) return null;
  const bid = num(raw.bid);
  const ask = num(raw.ask);
  const last = num(raw.last) ?? (bid !== undefined && ask !== undefined ? (bid + ask) / 2 : undefined);
  if (last === undefined) return null;
  const crossed = bid !== undefined && ask !== undefined && ask < bid;
  return { last, bid: crossed ? undefined : bid, ask: crossed ? undefined : ask, time: num(raw.time) };
}

const key = (instrument: string, timeframe: string) => `${instrument}|${timeframe}`;

export class BackendLiveClient {
  private ws: WebSocket | null = null;
  private readonly subs = new Map<string, Set<LiveListener>>();
  private readonly providers = new Map<string, string>();
  private backoff = 1000;
  private lastMessage = 0;
  private everConnected = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly url: () => string | null,
    private readonly open: WebSocketFactory = browserWebSocket,
  ) {}

  subscribe(instrument: string, timeframe: string, listener: LiveListener): () => void {
    const k = key(instrument, timeframe);
    let set = this.subs.get(k);
    const isNew = !set;
    if (!set) this.subs.set(k, (set = new Set()));
    set.add(listener);
    listener.onStatus?.({ state: "connecting", via: "backend" });
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.ws?.readyState === OPEN && isNew) this.send({ action: "subscribe", instrument, timeframe });
    else this.connect();

    return () => {
      const current = this.subs.get(k);
      if (!current) return;
      current.delete(listener);
      if (current.size > 0) return;
      this.subs.delete(k);
      if (this.ws?.readyState === OPEN) this.send({ action: "unsubscribe", instrument, timeframe });
      if (this.subs.size === 0) this.idleTimer = setTimeout(() => this.close(), IDLE_CLOSE_MS);
    };
  }

  /** Close the connection and forget every subscription. */
  close(): void {
    this.subs.clear();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.watchdog) clearInterval(this.watchdog);
    this.reconnectTimer = this.watchdog = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private connect(): void {
    if (this.ws || this.reconnectTimer) return;
    const url = this.url();
    if (!url) {
      this.broadcast({ state: "offline", via: "backend", detail: "No live data address is configured." });
      return;
    }
    let ws: WebSocket;
    try {
      ws = this.open(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      const reconnected = this.everConnected;
      this.everConnected = true;
      this.backoff = 1000;
      this.lastMessage = Date.now();
      for (const k of this.subs.keys()) {
        const [instrument, timeframe] = k.split("|");
        this.send({ action: "subscribe", instrument, timeframe });
      }
      if (reconnected) for (const set of this.subs.values()) for (const l of set) l.onResync?.();
      this.watchdog ??= setInterval(() => {
        if (this.ws?.readyState === OPEN && Date.now() - this.lastMessage > SILENCE_MS) this.ws.close();
      }, 10_000);
    };
    ws.onmessage = (event) => {
      this.lastMessage = Date.now();
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      this.handle(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; // closed on purpose
      this.ws = null;
      if (this.subs.size === 0) return;
      this.broadcast({ state: "offline", via: "backend", detail: "Reconnecting…" });
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose follows and handles it
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.subs.size === 0) return;
    const delay = this.backoff;
    this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private send(body: object): void {
    try {
      this.ws?.send(JSON.stringify(body));
    } catch {
      // the close handler reconnects
    }
  }

  private listeners(instrument?: string, timeframe?: string): LiveListener[] {
    if (!instrument) return [];
    if (timeframe) return [...(this.subs.get(key(instrument, timeframe)) ?? [])];
    return [...this.subs.entries()].filter(([k]) => k.startsWith(`${instrument}|`)).flatMap(([, set]) => [...set]);
  }

  private broadcast(status: LiveStatus): void {
    for (const set of this.subs.values()) for (const l of set) l.onStatus?.(status);
  }

  private handle(msg: ServerMessage): void {
    switch (msg.type) {
      case "subscription_confirmed": {
        if (msg.instrument && msg.provider) this.providers.set(msg.instrument, msg.provider);
        const status: LiveStatus =
          msg.live === false
            ? { state: "offline", via: "backend", provider: msg.provider, detail: msg.detail ?? "The live feed isn't running." }
            : { state: "live", via: "backend", provider: msg.provider };
        for (const l of this.listeners(msg.instrument, msg.timeframe)) l.onStatus?.(status);
        if (msg.candle) for (const l of this.listeners(msg.instrument, msg.timeframe)) l.onCandle(msg.candle, false);
        const quote = parseLiveQuote(msg.quote);
        if (quote) for (const l of this.listeners(msg.instrument, msg.timeframe)) l.onQuote?.(quote);
        break;
      }
      case "quote": {
        const quote = parseLiveQuote(msg.quote);
        if (quote) for (const l of this.listeners(msg.instrument)) l.onQuote?.(quote);
        break;
      }
      case "candle_update":
      case "candle_closed":
        if (!msg.candle) break;
        for (const l of this.listeners(msg.instrument, msg.timeframe)) {
          l.onStatus?.({ state: "live", via: "backend", provider: msg.provider });
          l.onCandle(msg.candle, msg.type === "candle_closed");
        }
        break;
      case "feed_status": {
        const previous = msg.instrument ? this.providers.get(msg.instrument) : undefined;
        if (msg.instrument && msg.provider) this.providers.set(msg.instrument, msg.provider);
        const ok = msg.status === "connected";
        for (const l of this.listeners(msg.instrument)) {
          l.onStatus?.({ state: ok ? "live" : "offline", via: "backend", provider: msg.provider, detail: msg.detail });
          // A different provider is a different price series: reload rather than splice them.
          if (previous && msg.provider && previous !== msg.provider) l.onResync?.();
        }
        break;
      }
      case "subscription_error":
        for (const l of this.listeners(msg.instrument, msg.timeframe)) {
          l.onStatus?.({ state: "offline", via: "backend", detail: msg.detail ?? "Live data isn't available." });
        }
        break;
      default: // heartbeat, unsubscribed
        break;
    }
  }
}
