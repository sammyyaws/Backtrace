import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { SessionSymbol } from "@/lib/api/backtesting";
import type { Timeframe } from "@/lib/market/timeframes";
import { workspaceApplied } from "../actions";
import { setInstrument, setTimeframe } from "./chartSlice";

/**
 * Bar replay (session only, never saved): the chart shows history up to `cursor` and moves forward one
 * bar at a time, so you can practise reading a market without seeing what came next. Indicators are
 * calculated on the shown bars only, so nothing leaks from the future.
 */
export const REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 3, 5, 10, 20, 50] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];
/**
 * A plain replay plays at most this many bars from where it started. Longer practice (any length,
 * trading, saved progress, statistics) is what backtesting sessions are for.
 */
export const REPLAY_BAR_LIMIT = 300;

export interface ReplayState {
  active: boolean;
  /** Waiting for the user to click the bar to start from. */
  selecting: boolean;
  /** Open time of the last bar shown; null until a start is chosen. */
  cursor: number | null;
  /** Where the current plain replay started (open time of its first bar): REPLAY_BAR_LIMIT counts from here. */
  origin: number | null;
  playing: boolean;
  /** Bars per second while playing. */
  speed: ReplaySpeed;
  /**
   * A chosen start date (Unix seconds). The chart then loads history from shortly before it instead of
   * the latest bars, so a replay can start anywhere in the past. Null: replay within the loaded bars.
   */
  startDate: number | null;
  /**
   * A backtesting session is open: every one of its symbols is shown as it was at `clock`, and
   * switching between them keeps the clock. Null: a plain replay (or none).
   */
  session: ActiveSession | null;
  /** The session clock (Unix seconds, UTC): bars that had closed by then are shown, nothing later. */
  clock: number | null;
}

export interface ActiveSession {
  id: string;
  name: string;
  startTime: number;
  /** The clock stops here (null: the present). */
  endTime?: number | null;
  step: Timeframe;
  symbols: SessionSymbol[];
}

export const initialReplayState: ReplayState = {
  active: false,
  selecting: false,
  cursor: null,
  origin: null,
  playing: false,
  speed: 1,
  startDate: null,
  session: null,
  clock: null,
};

const replaySlice = createSlice({
  name: "replay",
  initialState: initialReplayState,
  reducers: {
    startReplay(state) {
      state.active = true;
      state.selecting = true;
      state.playing = false;
    },
    /** Choose the start again (keeps the replay open). */
    selectReplayStart(state) {
      state.selecting = true;
      state.playing = false;
    },
    setReplayCursor(state, action: PayloadAction<number>) {
      if (state.selecting || state.origin === null) state.origin = action.payload; // a new start (kept across timeframes)
      state.cursor = action.payload;
      state.selecting = false;
    },
    setReplayPlaying(state, action: PayloadAction<boolean>) {
      state.playing = action.payload && (state.cursor !== null || state.clock !== null);
    },
    /** Open a backtesting session at its saved clock. */
    sessionOpened(state, action: PayloadAction<{ session: ActiveSession; clock: number }>) {
      return {
        ...initialReplayState,
        speed: state.speed,
        active: true,
        session: action.payload.session,
        clock: action.payload.clock,
        startDate: action.payload.clock,
      };
    },
    /** Move the session clock (clamped to the session's start). */
    setSessionClock(state, action: PayloadAction<number>) {
      if (state.session) state.clock = Math.max(state.session.startTime, action.payload);
    },
    setSessionStep(state, action: PayloadAction<Timeframe>) {
      if (state.session) state.session.step = action.payload;
    },
    setSessionSymbols(state, action: PayloadAction<SessionSymbol[]>) {
      if (state.session) state.session.symbols = action.payload;
    },
    /** The clock passed the loaded history: load again from the clock. */
    reanchorSession(state) {
      if (state.session && state.clock !== null) state.startDate = state.clock;
    },
    /** Start from a date: history around it is loaded, and the replay begins at its bar. */
    setReplayDate(state, action: PayloadAction<number>) {
      state.active = true;
      state.startDate = action.payload;
      state.cursor = null;
      state.origin = null;
      state.selecting = false;
      state.playing = false;
    },
    setReplaySpeed(state, action: PayloadAction<ReplaySpeed>) {
      state.speed = action.payload;
    },
    exitReplay() {
      return initialReplayState;
    },
  },
  extraReducers: (builder) => {
    // Another market: a plain replay starts over; in a session, switching between its symbols keeps
    // the clock (history is loaded from there), and any other symbol leaves the session.
    builder.addCase(setInstrument, (state, action) => {
      if (state.session && state.session.symbols.some((s) => s.instrumentId === action.payload)) {
        state.startDate = state.clock;
        state.playing = false;
        return;
      }
      return initialReplayState;
    });
    builder.addCase(workspaceApplied, () => initialReplayState);
    // Another timeframe: keep the place in time; history is loaded from there.
    builder.addCase(setTimeframe, (state) => {
      if (state.session) {
        state.startDate = state.clock;
        return;
      }
      if (state.startDate !== null && state.cursor !== null) {
        state.startDate = state.cursor;
        state.cursor = null;
        state.playing = false;
      }
    });
  },
});

export const {
  startReplay,
  selectReplayStart,
  setReplayCursor,
  setReplayDate,
  setReplayPlaying,
  setReplaySpeed,
  exitReplay,
  sessionOpened,
  setSessionClock,
  setSessionStep,
  setSessionSymbols,
  reanchorSession,
} = replaySlice.actions;
export default replaySlice.reducer;
