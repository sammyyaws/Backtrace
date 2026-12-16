import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { workspaceApplied } from "../actions";
import { setInstrument } from "./chartSlice";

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
}

export const initialReplayState: ReplayState = { active: false, selecting: false, cursor: null, playing: false, speed: 1 };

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
  },
});

export const { startReplay, selectReplayStart, setReplayCursor, setReplayPlaying, setReplaySpeed, exitReplay } = replaySlice.actions;
export default replaySlice.reducer;
