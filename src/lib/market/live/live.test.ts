import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Candle } from "../types";
import { BackendLiveClient } from "./backendFeed";
import { parseKline, subscribeBinance } from "./binanceFeed";
import { LiveAggregator, mergeLiveCandle, nextBarTime } from "./merge";
import type { LiveListener, LiveStatus } from "./types";

const bar = (time: number, close = 10, volume = 1): Candle => ({ time, open: 10, high: Math.max(10, close), low: Math.min(10, close), close, volume });

/** A WebSocket stand-in the tests drive by hand. */
class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  // test helpers
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}
const factory = (url: string) => new FakeSocket(url) as unknown as WebSocket;
const last = () => FakeSocket.all.at(-1)!;

function recorder() {
  const candles: [Candle, boolean][] = [];
  const statuses: LiveStatus[] = [];
  let resyncs = 0;
  const listener: LiveListener = {
    onCandle: (c, closed) => candles.push([c, closed]),
    onStatus: (s) => statuses.push(s),
    onResync: () => resyncs++,
  };
  return { listener, candles, statuses, resyncs: () => resyncs };
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("mergeLiveCandle", () => {
  it("replaces the forming bar, appends the next one, and asks to reload after a gap", () => {
    const list = [bar(0), bar(60)];
    expect(mergeLiveCandle(list, bar(60, 12), "1m")).toBe("changed");
    expect(list.at(-1)!.close).toBe(12);
    expect(mergeLiveCandle(list, bar(60, 12), "1m")).toBe("unchanged");
    expect(mergeLiveCandle(list, bar(120, 11), "1m")).toBe("changed");
    expect(list.map((c) => c.time)).toEqual([0, 60, 120]);
    expect(mergeLiveCandle(list, bar(300), "1m")).toBe("resync");
    expect(list).toHaveLength(3);
  });

  it("applies late corrections to bars it has and ignores unknown old ones", () => {
    const list = [bar(0), bar(180), bar(360)];
    expect(mergeLiveCandle(list, bar(180, 9), "3m")).toBe("changed");
    expect(list[1].close).toBe(9);
    expect(mergeLiveCandle(list, bar(60), "3m")).toBe("unchanged");
    expect(mergeLiveCandle([], bar(0), "1m")).toBe("resync");
  });

  it("knows month lengths", () => {
    const jan = Date.UTC(2026, 0, 1) / 1000;
    expect(nextBarTime(jan, "1M")).toBe(Date.UTC(2026, 1, 1) / 1000);
    expect(nextBarTime(jan, "1H")).toBe(jan + 3600);
  });
});

describe("LiveAggregator", () => {
  it("builds a larger bar from live parts", () => {
    const agg = new LiveAggregator("45m");
    const t = 2700 * 1000;
    agg.push({ time: t, open: 10, high: 11, low: 9, close: 10, volume: 2 });
    const out = agg.push({ time: t + 900, open: 10, high: 15, low: 8, close: 14, volume: 3 });
    expect(out).toEqual({ time: t, open: 10, high: 15, low: 8, close: 14, volume: 5 });
    agg.push({ time: t + 900, open: 10, high: 16, low: 8, close: 15, volume: 4 }); // same part, updated
    expect(agg.push({ time: t + 900, open: 10, high: 16, low: 8, close: 15, volume: 4 }).volume).toBe(6);
  });

  it("continues a bar that started before streaming without double-counting volume", () => {
    const agg = new LiveAggregator("3H");
    const t = 10800 * 50;
    const loaded = { time: t, open: 100, high: 120, low: 90, close: 110, volume: 50 }; // includes 4 of the current hour
    const out = agg.push({ time: t + 3600, open: 110, high: 111, low: 109, close: 111, volume: 4 }, loaded);
    expect(out.volume).toBe(50);
    const later = agg.push({ time: t + 3600, open: 110, high: 125, low: 109, close: 124, volume: 6 }, loaded);
    expect(later).toEqual({ time: t, open: 100, high: 125, low: 90, close: 124, volume: 52 });
  });
});

describe("BackendLiveClient", () => {
  it("subscribes once per instrument/timeframe, delivers candles and status, unsubscribes when the last viewer leaves", () => {
    const client = new BackendLiveClient(() => "ws://api/ws/market-data/", factory);
    const a = recorder();
    const b = recorder();
    const stopA = client.subscribe("binance:BTCUSDT", "1m", a.listener);
    const stopB = client.subscribe("binance:BTCUSDT", "1m", b.listener);
    expect(FakeSocket.all).toHaveLength(1);
    last().open();
    expect(last().sent).toEqual([{ action: "subscribe", instrument: "binance:BTCUSDT", timeframe: "1m" }]);

    last().receive({ type: "subscription_confirmed", instrument: "binance:BTCUSDT", timeframe: "1m", provider: "binance" });
    expect(a.statuses.at(-1)).toEqual({ state: "live", via: "backend", provider: "binance" });

    last().receive({ type: "candle_update", instrument: "binance:BTCUSDT", timeframe: "1m", provider: "binance", candle: bar(60) });
    last().receive({ type: "candle_closed", instrument: "binance:BTCUSDT", timeframe: "1m", provider: "binance", candle: bar(60, 11) });
    last().receive({ type: "candle_update", instrument: "binance:BTCUSDT", timeframe: "5m", provider: "binance", candle: bar(0) });
    expect(a.candles.map(([c, closed]) => [c.close, closed])).toEqual([[10, false], [11, true]]);
    expect(b.candles).toHaveLength(2);

    stopA();
    expect(last().sent).toHaveLength(1);
    stopB();
    expect(last().sent.at(-1)).toEqual({ action: "unsubscribe", instrument: "binance:BTCUSDT", timeframe: "1m" });
  });

  it("reports a backend without a running feed as not live", () => {
    const client = new BackendLiveClient(() => "ws://x", factory);
    const r = recorder();
    client.subscribe("binance:BTCUSDT", "1H", r.listener);
    last().open();
    last().receive({ type: "subscription_confirmed", instrument: "binance:BTCUSDT", timeframe: "1H", provider: "binance", live: false, detail: "The live feed isn't running." });
    expect(r.statuses.at(-1)?.state).toBe("offline");
  });

  it("reconnects with backoff, resubscribes and asks for a reload", () => {
    const client = new BackendLiveClient(() => "ws://x", factory);
    const r = recorder();
    client.subscribe("binance:ETHUSDT", "15m", r.listener);
    last().open();
    last().drop();
    expect(r.statuses.at(-1)?.state).toBe("offline");
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(2);
    last().open();
    expect(last().sent).toEqual([{ action: "subscribe", instrument: "binance:ETHUSDT", timeframe: "15m" }]);
    expect(r.resyncs()).toBe(1);
  });

  it("reloads when the backend switches provider", () => {
    const client = new BackendLiveClient(() => "ws://x", factory);
    const r = recorder();
    client.subscribe("unassigned:EURUSD", "1m", r.listener);
    last().open();
    last().receive({ type: "subscription_confirmed", instrument: "unassigned:EURUSD", timeframe: "1m", provider: "deriv" });
    last().receive({ type: "feed_status", instrument: "unassigned:EURUSD", provider: "ctrader", status: "connected", detail: "Live data now from ctrader" });
    expect(r.resyncs()).toBe(1);
    expect(r.statuses.at(-1)).toMatchObject({ state: "live", provider: "ctrader" });
  });

  it("closes a silent connection so it reconnects", () => {
    const client = new BackendLiveClient(() => "ws://x", factory);
    client.subscribe("binance:BTCUSDT", "1m", recorder().listener);
    last().open();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all[0].readyState).toBe(3);
  });
});

describe("Binance direct stream", () => {
  const kline = (t: number, close: string, volume: string, closed = false, i = "1m") =>
    JSON.stringify({ e: "kline", k: { t: t * 1000, o: "10", h: "20", l: "5", c: close, v: volume, x: closed, i } });

  it("parses klines and rejects anything else", () => {
    expect(parseKline(kline(60, "12.5", "3", true))).toEqual({ candle: { time: 60, open: 10, high: 20, low: 5, close: 12.5, volume: 3 }, closed: true });
    expect(parseKline("{}")).toBeNull();
    expect(parseKline("not json")).toBeNull();
  });

  it("streams native timeframes directly and builds others from the largest native one", () => {
    const direct = recorder();
    subscribeBinance("BTCUSDT", "1m", direct.listener, undefined, factory);
    expect(last().url).toMatch(/\/btcusdt@kline_1m$/);
    last().open();
    last().receive(JSON.parse(kline(60, "11", "1")));
    expect(direct.candles[0][0].close).toBe(11);

    const built = recorder();
    subscribeBinance("BTCUSDT", "45m", built.listener, undefined, factory);
    expect(last().url).toMatch(/\/btcusdt@kline_15m$/);
    last().open();
    const t = 2700 * 7;
    last().receive(JSON.parse(kline(t, "11", "1", true, "15m")));
    last().receive(JSON.parse(kline(t + 900, "12", "2", true, "15m")));
    last().receive(JSON.parse(kline(t + 1800, "13", "3", true, "15m")));
    const closes = built.candles.map(([c, closed]) => [c.time, c.close, c.volume, closed]);
    expect(closes).toEqual([
      [t, 11, 1, false],
      [t, 12, 3, false],
      [t, 13, 6, true],
    ]);
  });

  it("reconnects and asks for a reload after a drop", () => {
    const r = recorder();
    const stop = subscribeBinance("ETHUSDT", "1H", r.listener, undefined, factory);
    last().open();
    last().drop();
    vi.advanceTimersByTime(1000);
    last().open();
    expect(r.resyncs()).toBe(1);
    stop();
    expect(last().readyState).toBe(3);
  });
});
