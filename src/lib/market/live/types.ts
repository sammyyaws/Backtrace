import type { Candle, LiveQuote } from "../types";

/** Whether the chart is receiving live updates, and from where. */
export interface LiveStatus {
  state: "connecting" | "live" | "offline";
  /** "backend": the Data Engine's WebSocket. "binance": the browser's own Binance stream (fallback). */
  via?: "backend" | "binance";
  /** Provider streaming the data, when known. */
  provider?: string;
  detail?: string;
}

export interface LiveListener {
  /** A forming or finished bar of the subscribed timeframe. */
  onCandle(candle: Candle, closed: boolean): void;
  onStatus?(status: LiveStatus): void;
  /** Updates were missed (reconnect, provider switch): reload the history. */
  onResync?(): void;
  /** The latest price with bid and ask, when the feed provides them. */
  onQuote?(quote: LiveQuote): void;
}

/** The WebSocket constructor, injectable for tests. */
export type WebSocketFactory = (url: string) => WebSocket;

export const browserWebSocket: WebSocketFactory = (url) => new WebSocket(url);
