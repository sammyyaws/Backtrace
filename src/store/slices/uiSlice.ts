import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { THEMES, type Theme } from "@/config/theme";

export type { Theme };

export interface UiState {
  theme: Theme;
  rightSidebarOpen: boolean;
  bottomPanelOpen: boolean;
}

const initialState: UiState = {
  theme: "dark", // SRS §9.1: dark by default
  rightSidebarOpen: true,
  bottomPanelOpen: false,
};

const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    /** Cycles through THEMES in src/config/theme.ts. */
    toggleTheme(state) {
      state.theme = THEMES[(THEMES.indexOf(state.theme) + 1) % THEMES.length];
    },
    setTheme(state, action: PayloadAction<Theme>) {
      state.theme = action.payload;
    },
    toggleRightSidebar(state) {
      state.rightSidebarOpen = !state.rightSidebarOpen;
    },
    toggleBottomPanel(state) {
      state.bottomPanelOpen = !state.bottomPanelOpen;
    },
  },
});

export const { toggleTheme, setTheme, toggleRightSidebar, toggleBottomPanel } = uiSlice.actions;
export default uiSlice.reducer;
