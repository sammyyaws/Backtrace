import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { PointerMode } from "@/config/drawingTools";

/**
 * Active chart tool. Phase 2 extends this with the selected drawing tool,
 * magnet mode, etc.; drawings themselves will get their own slice.
 */
export interface ToolsState {
  pointerMode: PointerMode;
}

const initialState: ToolsState = { pointerMode: "crosshair" };

const toolsSlice = createSlice({
  name: "tools",
  initialState,
  reducers: {
    setPointerMode(state, action: PayloadAction<PointerMode>) {
      state.pointerMode = action.payload;
    },
  },
});

export const { setPointerMode } = toolsSlice.actions;
export default toolsSlice.reducer;
