import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Account, EngineEvent, Order, SessionState, Trade } from "@/lib/api/backtesting";
import { exitReplay, sessionOpened } from "./replaySlice";

/**
 * The open backtesting session's trading state, as the backend's execution engine last reported it:
 * the account, open trades and pending orders at `processedUntil`. Never saved locally: the backend
 * holds it. Cleared when the session is left.
 */
export interface BacktestState {
  sessionId: string | null;
  /** How far the engine has run. The clock may be behind it (review) but trading happens here. */
  processedUntil: number | null;
  readOnly: boolean;
  /** Session settings the ticket needs. */
  leverage: number;
  riskPercent: number;
  account: Account | null;
  positions: Trade[];
  orders: Order[];
  /** Fills, stop-losses and take-profits from the latest response, for notices. */
  events: EngineEvent[];
  /** Bumped on every fill, so lists of closed trades and statistics know to reload. */
  revision: number;
  error: string | null;
}

const initialState: BacktestState = {
  sessionId: null,
  processedUntil: null,
  readOnly: false,
  leverage: 100,
  riskPercent: 1,
  account: null,
  positions: [],
  orders: [],
  events: [],
  revision: 0,
  error: null,
};

const backtestSlice = createSlice({
  name: "backtest",
  initialState,
  reducers: {
    /** A response from the engine (state, advance, or any trading request). */
    engineState(state, action: PayloadAction<SessionState>) {
      const s = action.payload;
      if (state.sessionId !== null && state.sessionId !== s.session.id) return;
      state.sessionId = s.session.id;
      state.processedUntil = s.session.processedUntil;
      state.readOnly = s.session.readOnly;
      state.leverage = s.session.leverage;
      state.riskPercent = s.session.riskPercent;
      state.account = s.account;
      state.positions = s.positions;
      state.orders = s.orders;
      // Keep the last notice up until it's seen, unless there's news.
      if (s.events.length) state.events = s.events;
      if (s.events.length) state.revision += 1;
      state.error = null;
    },
    engineError(state, action: PayloadAction<string | null>) {
      state.error = action.payload;
    },
    eventsSeen(state) {
      state.events = [];
    },
    tradesChanged(state) {
      state.revision += 1;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(sessionOpened, (_state, action) => ({ ...initialState, sessionId: action.payload.session.id }));
    builder.addCase(exitReplay, () => initialState);
  },
});

export const { engineState, engineError, eventsSeen, tradesChanged } = backtestSlice.actions;
export default backtestSlice.reducer;
