import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { DEFAULT_SETTINGS, type LayerId, type PriceActionSettings, type ScopeFilter } from "@/lib/priceaction";
import { workspaceApplied } from "../actions";

/**
 * Price action display settings for the current workspace (Price Action SRS §18.5 visibility).
 * Only what to SHOW; detection parameters are fixed in lib/priceaction/config.ts for version 1.
 * Saved with the workspace. Detected objects themselves are never saved: they are recalculated
 * from the candles, and they are never stored as drawings (SRS §18.5, §22.2).
 */

const slice = createSlice({
  name: "priceAction",
  initialState: DEFAULT_SETTINGS,
  reducers: {
    setPriceActionEnabled(state, action: PayloadAction<boolean>) {
      state.enabled = action.payload;
    },
    setLayer(state, action: PayloadAction<{ layer: LayerId; on: boolean }>) {
      state.layers[action.payload.layer] = action.payload.on;
    },
    setShowHistory(state, action: PayloadAction<boolean>) {
      state.showHistory = action.payload;
    },
    setScope(state, action: PayloadAction<ScopeFilter>) {
      state.scope = action.payload;
    },
    setMaxLive(state, action: PayloadAction<number>) {
      state.maxLive = action.payload;
    },
  },
  extraReducers: (b) => {
    b.addCase(workspaceApplied, (_s, a) => a.payload.priceAction);
  },
});

export const { setPriceActionEnabled, setLayer, setShowHistory, setScope, setMaxLive } = slice.actions;
export type { PriceActionSettings };
export default slice.reducer;
