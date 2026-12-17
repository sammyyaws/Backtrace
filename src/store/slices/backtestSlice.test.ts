import { describe, expect, it } from "vitest";
import type { SessionState, Trade } from "@/lib/api/backtesting";
import { LineStyle } from "lightweight-charts";
import { tradeLineSpecs } from "@/components/chart/useTradeLines";
import reducer, { engineState, eventsSeen } from "./backtestSlice";
import replayReducer, { exitReplay, sessionOpened, setSessionClock } from "./replaySlice";

const session = { id: "s1", name: "Test", startTime: 1000, step: "1H" as const, symbols: [{ instrumentId: "binance:BTCUSDT", timeframe: "1H" as const }] };

const trade: Trade = {
  trade: 1, instrumentId: "binance:BTCUSDT", side: "buy", status: "open", entryPrice: 100, quantity: 1, remaining: 1,
  stopLoss: 95, takeProfit: 110, initialStopLoss: 95, initialTakeProfit: 110, riskAmount: 5, exitPrice: null, grossPnl: 0,
  commission: 0, spreadCost: 0, slippageCost: 0, netPnl: 0, unrealizedPnl: 1, rMultiple: null, openedAt: 1000, closedAt: null,
  comment: "", setup: "",
};

function state(overrides: Partial<SessionState> = {}): SessionState {
  return {
    session: { id: "s1", processedUntil: 5000, readOnly: false, leverage: 50, riskPercent: 2 } as SessionState["session"],
    account: { balance: 10_000, equity: 10_001, unrealized: 1, marginUsed: 2, freeMargin: 9_999, openRisk: 5, time: 5000 },
    priced: true,
    positions: [trade],
    orders: [],
    events: [],
    ...overrides,
  };
}

describe("backtest trading state", () => {
  it("follows the engine's replies for the open session only", () => {
    let s = reducer(undefined, sessionOpened({ session, clock: 1000 }));
    s = reducer(s, engineState(state()));
    expect(s.processedUntil).toBe(5000);
    expect(s.leverage).toBe(50);
    expect(s.positions).toHaveLength(1);
    // a late reply for another session is ignored
    s = reducer(s, engineState({ ...state({ positions: [] }), session: { ...state().session, id: "other" } }));
    expect(s.positions).toHaveLength(1);
  });

  it("keeps fill notices until seen and counts revisions", () => {
    let s = reducer(undefined, sessionOpened({ session, clock: 1000 }));
    const fill = { kind: "filled" as const, trade: 1, order: "o", symbol: "BTCUSD", instrumentId: "binance:BTCUSDT", price: 100, quantity: 1, time: 1060 };
    s = reducer(s, engineState(state({ events: [fill] })));
    expect(s.events).toHaveLength(1);
    expect(s.revision).toBe(1);
    s = reducer(s, engineState(state()));
    expect(s.events).toHaveLength(1);
    s = reducer(s, eventsSeen());
    expect(s.events).toHaveLength(0);
    expect(reducer(s, exitReplay()).sessionId).toBeNull();
  });

  it("keeps the session clock at or after the start", () => {
    let r = replayReducer(undefined, sessionOpened({ session, clock: 2000 }));
    r = replayReducer(r, setSessionClock(10));
    expect(r.clock).toBe(1000);
  });
});

describe("trade lines", () => {
  const palette = { entry: "E", stop: "S", target: "T", order: "O" } as Parameters<typeof tradeLineSpecs>[3];

  it("draws entry, stop-loss and take-profit of the chart symbol's trades and its pending orders", () => {
    const order = {
      id: "o1", instrumentId: "binance:BTCUSDT", type: "limit" as const, side: "sell" as const, quantity: 2, price: 120, stopLoss: null,
      takeProfit: 100, status: "pending" as const, rejectReason: "", addTo: null, trade: null, placedAt: 0, filledAt: null, cancelledAt: null,
      comment: "", setup: "",
    };
    const lines = tradeLineSpecs("binance:BTCUSDT", [trade, { ...trade, trade: 2, instrumentId: "binance:ETHUSDT" }], [order], palette);
    expect(lines.map((l) => [l.key, l.price, l.color])).toEqual([
      ["p1e", 100, "E"],
      ["p1s", 95, "S"],
      ["p1t", 110, "T"],
      ["oo1", 120, "O"],
      ["oo1t", 100, "T"],
    ]);
    expect(lines[3].style).toBe(LineStyle.Dotted);
  });
});
