import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

/**
 * What the pointer does on the chart.
 *  cursor     plain pointer (no crosshair)      crosshair  pointer plus crosshair
 *  select     drag a box to select drawings     eraser     click a drawing to delete it
 * When `activeToolId` is set, the pointer draws that tool instead (Drawing Tools Spec §2.1).
 */
export const POINTER_MODE_IDS = ["cursor", "crosshair", "select", "eraser"] as const;
export type PointerMode = (typeof POINTER_MODE_IDS)[number];

export interface ToolsState {
  pointerMode: PointerMode;
  /** Registry id of the drawing tool being used, or null. */
  activeToolId: string | null;
}

const initialState: ToolsState = { pointerMode: "crosshair", activeToolId: null };

const toolsSlice = createSlice({
  name: "tools",
  initialState,
  reducers: {
    /** Choosing a pointer mode leaves drawing mode. */
    setPointerMode(state, action: PayloadAction<PointerMode>) {
      state.pointerMode = action.payload;
      state.activeToolId = null;
    },
    setActiveTool(state, action: PayloadAction<string | null>) {
      state.activeToolId = action.payload;
    },
  },
});

export const { setPointerMode, setActiveTool } = toolsSlice.actions;
export default toolsSlice.reducer;
