import { describe, expect, it } from "vitest";
import { initialChartState } from "../slices/chartSlice";
import { defaultSnapshot, sanitizeSnapshot } from "./snapshot";

describe("sanitizeSnapshot", () => {
  it("returns defaults for garbage", () => {
    expect(sanitizeSnapshot(null)).toEqual(defaultSnapshot(null));
    expect(sanitizeSnapshot(42)).toEqual(defaultSnapshot(null));
  });

  it("keeps valid chart settings", () => {
    const snap = sanitizeSnapshot({
      chart: { instrumentId: "binance:ETHUSDT", timeframe: "4H", chartType: "line", priceScaleMode: "log" },
      activeWatchlistId: "w1",
    });
    expect(snap.chart).toEqual({ instrumentId: "binance:ETHUSDT", timeframe: "4H", chartType: "line", priceScaleMode: "log" });
    expect(snap.activeWatchlistId).toBe("w1");
  });

  it("replaces unknown instruments, timeframes and chart types", () => {
    const snap = sanitizeSnapshot({ chart: { instrumentId: "gone:XYZ", timeframe: "7m", chartType: "renko", priceScaleMode: "weird" } });
    expect(snap.chart).toEqual(initialChartState);
  });
});
