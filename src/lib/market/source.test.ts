import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Routing between the Data Engine and the direct Binance source, and the live fallback. */

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.stubEnv("NEXT_PUBLIC_MARKET_SOURCE", ""); // auto: ask the backend
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("market source", () => {
  it("uses the backend when it answers, and asks only once", async () => {
    const fetchMock = vi.fn(() => json({ timeframes: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const { marketSource } = await import("./source");
    expect(await marketSource()).toBe("backend");
    expect(await marketSource()).toBe("backend");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to direct when there's no backend (404 page or no connection)", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("<html>404</html>", { status: 404 }))));
    let { marketSource } = await import("./source");
    expect(await marketSource()).toBe("direct");
    vi.resetModules();
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    ({ marketSource } = await import("./source"));
    expect(await marketSource()).toBe("direct");
  });

  it("honours NEXT_PUBLIC_MARKET_SOURCE", async () => {
    vi.stubEnv("NEXT_PUBLIC_MARKET_SOURCE", "direct");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { marketSource } = await import("./source");
    expect(await marketSource()).toBe("direct");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("loading through the backend", () => {
  it("gets candles and quotes from /api/market-data/", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        calls.push(url);
        if (url.includes("/timeframes")) return json({ timeframes: [] });
        if (url.includes("/candles")) return json({ candles: [{ time: 60, open: 1, high: 2, low: 0.5, close: 1.5, volume: 3 }], provider: "binance" });
        return json({ quotes: { "binance:BTCUSDT": { last: 100, change: 1, changePercent: 1, high: 101, low: 99, volume: null }, "binance:ETHUSDT": { last: null, change: null, changePercent: null, high: null, low: null, volume: null } } });
      }),
    );
    const { loadCandles, loadQuotes } = await import("./service");
    const candles = await loadCandles({ instrumentId: "binance:BTCUSDT", timeframe: "45m", limit: 300 });
    expect(candles).toEqual([{ time: 60, open: 1, high: 2, low: 0.5, close: 1.5, volume: 3 }]);
    expect(calls[1]).toBe("/api/market-data/binance:BTCUSDT/candles?timeframe=45m&limit=300");
    const quotes = await loadQuotes(["binance:BTCUSDT", "binance:ETHUSDT", "unassigned:EURUSD"]);
    expect(Object.keys(quotes)).toEqual(["binance:BTCUSDT"]);
    expect(quotes["binance:BTCUSDT"]).toEqual({ instrumentId: "binance:BTCUSDT", last: 100, change: 1, changePercent: 1, high: 101, low: 99, volume: undefined });
  });

  it("shows the backend's own error message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => (url.includes("/timeframes") ? json({ timeframes: [] }) : json({ detail: "Binance can't be reached right now." }, 502))),
    );
    const { loadCandles } = await import("./service");
    await expect(loadCandles({ instrumentId: "binance:BTCUSDT", timeframe: "1H" })).rejects.toThrow("Binance can't be reached right now.");
  });
});

describe("live fallback", () => {
  class Socket {
    static urls: string[] = [];
    static last: Socket;
    readyState = 0;
    onopen: (() => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    constructor(public url: string) {
      Socket.urls.push(url);
      Socket.last = this;
    }
    send() {}
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
  }

  it("switches a Binance chart to the browser's own stream when the backend's live feed isn't running", async () => {
    vi.useFakeTimers();
    Socket.urls = [];
    vi.stubGlobal("WebSocket", Socket);
    vi.stubEnv("NEXT_PUBLIC_MARKET_SOURCE", "backend");
    vi.stubEnv("NEXT_PUBLIC_MARKET_WS_URL", "ws://localhost:8000/ws/market-data/");
    const { subscribeLiveCandles } = await import("./live");
    const { getInstrument } = await import("./instruments");
    const statuses: string[] = [];
    let resyncs = 0;
    subscribeLiveCandles(getInstrument("binance:BTCUSDT")!, "1m", { onCandle: () => {}, onStatus: (s) => statuses.push(`${s.via}:${s.state}`), onResync: () => resyncs++ }, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(Socket.urls).toEqual(["ws://localhost:8000/ws/market-data/"]);
    Socket.last.readyState = 1;
    Socket.last.onopen?.();
    Socket.last.onmessage?.({ data: JSON.stringify({ type: "subscription_confirmed", instrument: "binance:BTCUSDT", timeframe: "1m", provider: "binance", live: false }) });
    await vi.advanceTimersByTimeAsync(8000);
    expect(Socket.urls.at(-1)).toContain("streams=btcusdt@kline_1m/btcusdt@aggTrade");
    expect(statuses).toContain("backend:offline");
    expect(statuses.at(-1)).toBe("binance:connecting");
    expect(resyncs).toBe(1);
  });

  it("stays on the backend when its feed is live", async () => {
    vi.useFakeTimers();
    Socket.urls = [];
    vi.stubGlobal("WebSocket", Socket);
    vi.stubEnv("NEXT_PUBLIC_MARKET_SOURCE", "backend");
    vi.stubEnv("NEXT_PUBLIC_MARKET_WS_URL", "ws://localhost:8000/ws/market-data/");
    const { subscribeLiveCandles } = await import("./live");
    const { getInstrument } = await import("./instruments");
    subscribeLiveCandles(getInstrument("binance:BTCUSDT")!, "1m", { onCandle: () => {} }, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    Socket.last.readyState = 1;
    Socket.last.onopen?.();
    Socket.last.onmessage?.({ data: JSON.stringify({ type: "subscription_confirmed", instrument: "binance:BTCUSDT", timeframe: "1m", provider: "binance" }) });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(Socket.urls).toHaveLength(1);
  });
});

describe("loading straight from Binance", () => {
  it("fills seconds charts with several 1s windows, not one 1000-bar page", async () => {
    vi.stubEnv("NEXT_PUBLIC_MARKET_SOURCE", "direct");
    const now = 1_700_000_000; // a multiple of 30 minus 20s, so the oldest window starts mid-bucket
    vi.spyOn(Date, "now").mockReturnValue(now * 1000);
    const windows: [number, number][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        const q = new URL(url).searchParams;
        expect(q.get("interval")).toBe("1s");
        const start = Number(q.get("startTime")) / 1000;
        const end = Number(q.get("endTime")) / 1000;
        windows.push([start, end]);
        const rows = [];
        for (let t = start; t <= end; t++) rows.push([t * 1000, "1", "2", "0.5", "1.5", "1"]);
        return json(rows);
      }),
    );
    const { loadCandles } = await import("./service");
    const candles = await loadCandles({ instrumentId: "binance:BTCUSDT", timeframe: "30s", limit: 500 });

    expect(windows).toHaveLength(15); // 500 × 30 = 15,000 one-second bars
    expect(new Set(windows.map(([a, b]) => b - a))).toEqual(new Set([999]));
    expect(candles.length).toBeGreaterThanOrEqual(499);
    expect(candles.length).toBeLessThanOrEqual(500);
    expect(candles.at(-1)!.time).toBe(now - (now % 30));
    expect(candles.every((c) => c.time % 30 === 0)).toBe(true);
    // Every bar but the forming one is built from a full 30 seconds.
    expect(candles.slice(0, -1).every((c) => c.volume === 30)).toBe(true);
    vi.restoreAllMocks();
  });

  it("never makes more than MAX_PAGES requests", async () => {
    vi.stubEnv("NEXT_PUBLIC_MARKET_SOURCE", "direct");
    const fetchMock = vi.fn(() => json([]));
    vi.stubGlobal("fetch", fetchMock);
    const { loadCandles, MAX_PAGES } = await import("./service");
    await loadCandles({ instrumentId: "binance:BTCUSDT", timeframe: "30s", limit: 5000 });
    expect(fetchMock).toHaveBeenCalledTimes(MAX_PAGES);
  });
});
