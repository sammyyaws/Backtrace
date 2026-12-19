import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { THEMES, type Theme } from "@/config/theme";

export type { Theme };

export interface UiState {
  theme: Theme;
  rightSidebarOpen: boolean;
  bottomPanelOpen: boolean;
  /** The bottom panel's selected tab (an id from src/config/bottomPanel.ts); null: the first one. */
  bottomPanelTab: string | null;
  /** Mobile only: the floating button shows/hides the tool rails (hidden by default). */
  mobileDockOpen: boolean;
  /** Mobile only: the watchlist panel opened from the right rail. */
  mobileWatchlistOpen: boolean;
  /** The drawing tool picker (flyout / bottom sheet): which tab it opens on, or null when closed. */
  toolMenu: string | null;
  /** The full drawing settings dialog (all options of the selected drawing). */
  drawingDialogOpen: boolean;
  /** Indicator library (search and add) open. */
  indicatorLibraryOpen: boolean;
  /** Indicator whose settings dialog is open, or null. */
  indicatorDialogId: string | null;
}

const initialState: UiState = {
  theme: "dark", // SRS §9.1: dark by default
  rightSidebarOpen: true,
  bottomPanelOpen: false,
  bottomPanelTab: null,
  mobileDockOpen: false,
  mobileWatchlistOpen: false,
  toolMenu: null,
  drawingDialogOpen: false,
  indicatorLibraryOpen: false,
  indicatorDialogId: null,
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
    /** Open the bottom panel on one of its tabs (the toolbar's Backtesting button, ...). */
    openBottomPanelTab(state, action: PayloadAction<string>) {
      state.bottomPanelTab = action.payload;
      state.bottomPanelOpen = true;
    },
    setBottomPanelOpen(state, action: PayloadAction<boolean>) {
      state.bottomPanelOpen = action.payload;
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
    setToolMenu(state, action: PayloadAction<string | null>) {
      state.toolMenu = action.payload;
    },
    setDrawingDialogOpen(state, action: PayloadAction<boolean>) {
      state.drawingDialogOpen = action.payload;
    },
    setIndicatorLibraryOpen(state, action: PayloadAction<boolean>) {
      state.indicatorLibraryOpen = action.payload;
    },
    setIndicatorDialog(state, action: PayloadAction<string | null>) {
      state.indicatorDialogId = action.payload;
    },
  },
});

export const {
  toggleTheme,
  setTheme,
  toggleRightSidebar,
  toggleBottomPanel,
  setBottomPanelOpen,
  openBottomPanelTab,
  toggleMobileDock,
  setMobileWatchlistOpen,
  setToolMenu,
  setDrawingDialogOpen,
  setIndicatorLibraryOpen,
  setIndicatorDialog,
} = uiSlice.actions;
export default uiSlice.reducer;
