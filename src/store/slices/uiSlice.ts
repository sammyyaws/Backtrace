import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { THEMES, type Theme } from "@/config/theme";

export type { Theme };

export interface UiState {
  theme: Theme;
  rightSidebarOpen: boolean;
  bottomPanelOpen: boolean;
  /** Mobile only: the floating button shows/hides the tool rails (hidden by default). */
  mobileDockOpen: boolean;
  /** Mobile only: the watchlist panel opened from the right rail. */
  mobileWatchlistOpen: boolean;
}

const initialState: UiState = {
  theme: "dark", // SRS §9.1: dark by default
  rightSidebarOpen: true,
  bottomPanelOpen: false,
  mobileDockOpen: false,
  mobileWatchlistOpen: false,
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
    toggleMobileDock(state) {
      state.mobileDockOpen = !state.mobileDockOpen;
      if (!state.mobileDockOpen) state.mobileWatchlistOpen = false; // hiding the dock hides its panels
    },
    setMobileWatchlistOpen(state, action: PayloadAction<boolean>) {
      state.mobileWatchlistOpen = action.payload;
    },
  },
});

export const {
  toggleTheme,
  setTheme,
  toggleRightSidebar,
  toggleBottomPanel,
  toggleMobileDock,
  setMobileWatchlistOpen,
} = uiSlice.actions;
export default uiSlice.reducer;
