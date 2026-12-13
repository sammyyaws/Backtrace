import { afterEach, describe, expect, it, vi } from "vitest";
import { parseTickers } from "./providers/binance";
import { loadQuotes } from "./service";

const ticker = (symbol: string, last: string) => ({
  symbol,
  lastPrice: last,
  priceChange: "100",
  priceChangePercent: "1.5",
  highPrice: "110",
  lowPrice: "90",
  volume: "1234",
});

afterEach(() => vi.unstubAllGlobals());

describe("parseTickers", () => {
  it("maps Binance 24h tickers and drops rows with non-numeric prices", () => {
    const map = parseTickers([ticker("BTCUSDT", "97000.5"), ticker("BADUSDT", "n/a")]);
    expect([...map.keys()]).toEqual(["BTCUSDT"]);
    expect(map.get("BTCUSDT")).toMatchObject({ last: 97000.5, changePercent: 1.5, high: 110, low: 90, volume: 1234 });
  });
});

describe("loadQuotes", () => {
  it("returns quotes only for instruments with a provider, keyed by instrument id", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => [ticker("BTCUSDT", "50000"), ticker("ETHUSDT", "3000")] }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadQuotes(["binance:BTCUSDT", "binance:ETHUSDT", "unassigned:EURUSD", "nope"]);

    expect(Object.keys(result).sort()).toEqual(["binance:BTCUSDT", "binance:ETHUSDT"]);
    expect(result["binance:BTCUSDT"].last).toBe(50000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls as unknown[][])[0][0])).toContain("ticker/24hr");
  });

  it("makes no request when nothing has a provider", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await loadQuotes(["unassigned:EURUSD"])).toEqual({});
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
