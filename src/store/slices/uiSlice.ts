import { createSlice } from "@reduxjs/toolkit";

export type Theme = "dark" | "light";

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
    toggleTheme(state) {
      state.theme = state.theme === "dark" ? "light" : "dark";
    },
    toggleRightSidebar(state) {
      state.rightSidebarOpen = !state.rightSidebarOpen;
    },
    toggleBottomPanel(state) {
      state.bottomPanelOpen = !state.bottomPanelOpen;
    },
  },
});

export const { toggleTheme, toggleRightSidebar, toggleBottomPanel } = uiSlice.actions;
export default uiSlice.reducer;
