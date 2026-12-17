import { describe, expect, it } from "vitest";
import type { Quote } from "@/lib/api/backtesting";
import { levelProblem, lotsForRisk, marginFor, marketEntry, moneyFor, riskReward, roundLots } from "./sizing";

const eurusd: Quote = {
  instrumentId: "dukascopy:EURUSD", time: 0, bid: 1.1, ask: 1.1001, spread: 0.0001, contractSize: 100_000,
  minLot: 0.01, lotStep: 0.01, quoteCurrency: "USD", usdPerQuote: 1, tickSize: 0.00001,
};
const usdjpy: Quote = { ...eurusd, instrumentId: "dukascopy:USDJPY", bid: 150, ask: 150.01, quoteCurrency: "JPY", usdPerQuote: 1 / 150 };

describe("order ticket maths", () => {
  it("values price moves in USD", () => {
    expect(moneyFor(eurusd, 0.001, 1)).toBeCloseTo(100); // 10 pips on 1 lot
    expect(moneyFor(usdjpy, 0.15, 1)).toBeCloseTo(100); // 15,000 JPY
  });

  it("fills buys at the ask and sells at the bid", () => {
    expect(marketEntry(eurusd, "buy")).toBe(1.1001);
    expect(marketEntry(eurusd, "sell")).toBe(1.1);
  });

  it("sizes a trade from the money at risk", () => {
    // 20 pips stop, $100 risk -> 0.5 lots
    expect(lotsForRisk(eurusd, 1.1, 1.098, 100)).toBe(0.5);
    expect(lotsForRisk(eurusd, 1.1, 1.098, 0.5)).toBeNull(); // under the minimum
    expect(lotsForRisk(eurusd, 1.1, null, 100)).toBeNull();
    expect(roundLots(eurusd, 0.129999)).toBe(0.12);
  });

  it("works out reward to risk, margin, and level sides", () => {
    expect(riskReward(1.1, 1.098, 1.104)).toBeCloseTo(2);
    expect(riskReward(1.1, null, 1.104)).toBeNull();
    expect(marginFor(eurusd, 1.1, 1, 100)).toBeCloseTo(1100);
    expect(levelProblem("buy", 1.1, 1.2, null)).toMatch(/below/);
    expect(levelProblem("sell", 1.1, 1.2, 1.0)).toBeNull();
  });
});
