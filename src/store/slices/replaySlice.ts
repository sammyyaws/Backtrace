import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { workspaceApplied } from "../actions";
import { setInstrument, setTimeframe } from "./chartSlice";

/**
 * Bar replay (session only, never saved): the chart shows history up to `cursor` and moves forward one
 * bar at a time, so you can practise reading a market without seeing what came next. Indicators are
 * calculated on the shown bars only, so nothing leaks from the future.
 */
export const REPLAY_SPEEDS = [1, 2, 3, 5, 10] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

export interface ReplayState {
  active: boolean;
  /** Waiting for the user to click the bar to start from. */
  selecting: boolean;
  /** Open time of the last bar shown; null until a start is chosen. */
  cursor: number | null;
  playing: boolean;
  /** Bars per second while playing. */
  speed: ReplaySpeed;
  /**
   * A chosen start date (Unix seconds). The chart then loads history from shortly before it instead of
   * the latest bars, so a replay can start anywhere in the past. Null: replay within the loaded bars.
   */
  startDate: number | null;
}

export const initialReplayState: ReplayState = { active: false, selecting: false, cursor: null, playing: false, speed: 1, startDate: null };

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
      state.cursor = action.payload;
      state.selecting = false;
    },
    setReplayPlaying(state, action: PayloadAction<boolean>) {
      state.playing = action.payload && state.cursor !== null;
    },
    /** Start from a date: history around it is loaded, and the replay begins at its bar. */
    setReplayDate(state, action: PayloadAction<number>) {
      state.active = true;
      state.startDate = action.payload;
      state.cursor = null;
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
    // Another market, or another workspace: start over.
    builder.addCase(setInstrument, () => initialReplayState);
    builder.addCase(workspaceApplied, () => initialReplayState);
    // Another timeframe: keep the place in time; history is loaded from there.
    builder.addCase(setTimeframe, (state) => {
      if (state.startDate !== null && state.cursor !== null) {
        state.startDate = state.cursor;
        state.cursor = null;
        state.playing = false;
      }
    });
  },
});

export const { startReplay, selectReplayStart, setReplayCursor, setReplayDate, setReplayPlaying, setReplaySpeed, exitReplay } =
  replaySlice.actions;
export default replaySlice.reducer;
