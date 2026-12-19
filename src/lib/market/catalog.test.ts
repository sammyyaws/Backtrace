import { afterEach, describe, expect, it } from "vitest";
import { parseCatalog } from "./catalog";
import {
  catalogAssetClasses,
  catalogProviders,
  getInstrument,
  isKnownInstrumentId,
  resetCatalog,
  searchInstruments,
  setCatalog,
} from "./instruments";
import { isTimeframeSupported } from "./service";

const deriv = (code: string, symbol: string, name: string, assetClass: string, status = "active") => ({
  id: `deriv:${code}`,
  symbol,
  providerSymbol: code,
  name,
  assetClass,
  exchange: "Deriv",
  provider: "deriv",
  pricePrecision: 4,
  tickSize: 0.0001,
  tradingSession: "24x7",
  status,
});

const BACKEND = [
  deriv("R_75", "R_75", "Volatility 75 Index", "synthetic"),
  deriv("1HZ100V", "1HZ100V", "Volatility 100 (1s) Index", "synthetic"),
  deriv("BOOM1000", "BOOM1000", "Boom 1000 Index", "synthetic"),
  deriv("frxEURUSD", "EURUSD", "EUR/USD", "forex"),
  deriv("OTC_NDX", "NDX", "US Tech 100", "index"),
  deriv("frxXAUUSD", "XAUUSD", "Gold/USD", "commodity", "unavailable"),
];

afterEach(() => resetCatalog());

describe("catalog", () => {
  it("drops malformed rows instead of failing", () => {
    const rows = parseCatalog([...BACKEND, { id: 1 }, null, { ...BACKEND[0], id: "deriv:X", assetClass: "weird" }]);
    expect(rows.map((r) => r.id)).toEqual(BACKEND.map((r) => r.id));
    expect(parseCatalog("nope")).toEqual([]);
  });

  it("keeps the seed instruments the backend doesn't send", () => {
    setCatalog(parseCatalog(BACKEND));
    expect(getInstrument("deriv:R_75")?.name).toBe("Volatility 75 Index");
    expect(getInstrument("binance:BTCUSDT")).toBeDefined();
  });

  it("keeps saved ids of backend providers before the catalog arrives", () => {
    expect(isKnownInstrumentId("deriv:R_75")).toBe(true);
    expect(isKnownInstrumentId("binance:BTCUSDT")).toBe(true);
    expect(isKnownInstrumentId("nowhere:X")).toBe(false);
  });
});

describe("searchInstruments", () => {
  it("filters as you type by symbol, provider symbol or name, best matches first", () => {
    setCatalog(parseCatalog(BACKEND));
    expect(searchInstruments("vol").map((i) => i.id)).toEqual(["deriv:R_75", "deriv:1HZ100V"]);
    expect(searchInstruments("boom")[0].id).toBe("deriv:BOOM1000");
    expect(searchInstruments("frxeur")[0].id).toBe("deriv:frxEURUSD");
    expect(searchInstruments("tech")[0].id).toBe("deriv:OTC_NDX");
    expect(searchInstruments("vol 75").map((i) => i.id)).toEqual(["deriv:R_75"]);
    expect(searchInstruments("zzz")).toEqual([]);
  });

  it("drops old placeholders and puts unavailable symbols last", () => {
    const placeholder = { ...BACKEND[3], id: "unassigned:US100", provider: "unassigned", symbol: "US100" };
    setCatalog(parseCatalog([...BACKEND, placeholder]));
    expect(getInstrument("unassigned:US100")).toBeUndefined();
    expect(searchInstruments("eurusd").map((i) => i.id)).toEqual(["deriv:frxEURUSD"]);
    expect(searchInstruments("").at(-1)?.status).toBe("unavailable");
  });

  it("filters by data source; Dukascopy only, and only when backtesting", () => {
    setCatalog(parseCatalog([...BACKEND, { ...BACKEND[3], id: "dukascopy:EURUSD", provider: "dukascopy", exchange: "Dukascopy" }]));
    // Dukascopy is for backtesting sessions only: left out of the normal search
    expect(searchInstruments("eurusd").map((i) => i.id)).toEqual(["deriv:frxEURUSD"]);
    expect(catalogProviders()).toEqual(["binance", "deriv"]);
    expect(searchInstruments("eurusd", { provider: "dukascopy", backtesting: true }).map((i) => i.id)).toEqual(["dukascopy:EURUSD"]);
    // Session setup: backtesting sources only (Deriv's EURUSD is left out)
    expect(searchInstruments("eurusd", { backtesting: true }).map((i) => i.id)).toEqual(["dukascopy:EURUSD"]);
    expect(catalogProviders(true)).toEqual(["binance", "deriv", "dukascopy"]);
  });

  it("filters by asset class and leaves out excluded ids", () => {
    setCatalog(parseCatalog(BACKEND));
    expect(searchInstruments("", { assetClass: "synthetic" }).map((i) => i.id)).toEqual(["deriv:R_75", "deriv:1HZ100V", "deriv:BOOM1000"]);
    expect(searchInstruments("vol", { exclude: ["deriv:R_75"] }).map((i) => i.id)).toEqual(["deriv:1HZ100V"]);
    expect(catalogAssetClasses()).toEqual(["forex", "index", "synthetic", "commodity", "crypto"]);
  });

  it("knows which timeframes Deriv instruments support", () => {
    setCatalog(parseCatalog(BACKEND));
    expect(isTimeframeSupported("deriv:R_75", "1m")).toBe(true);
    expect(isTimeframeSupported("deriv:R_75", "1W")).toBe(true); // built from 1D
    expect(isTimeframeSupported("deriv:R_75", "1s")).toBe(true); // built from ticks by the backend
    expect(isTimeframeSupported("deriv:R_75", "15s")).toBe(true);
    setCatalog(parseCatalog([{ ...BACKEND[3], id: "dukascopy:EURUSD", provider: "dukascopy", providerSymbol: "EURUSD" }]));
    expect(isTimeframeSupported("dukascopy:EURUSD", "15m")).toBe(true); // built from 1m
    expect(isTimeframeSupported("dukascopy:EURUSD", "4H")).toBe(true); // built from 1H
    expect(isTimeframeSupported("dukascopy:EURUSD", "1s")).toBe(false);
  });
});
