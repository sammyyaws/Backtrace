import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { getIndicator } from "@/lib/indicators";

/**
 * Indicator library preferences that follow the USER, not the workspace (Indicator Engine SRS §3):
 * favourite and recently used indicators. Stored in IndexedDB `meta` under "indicatorPrefs".
 */

export interface IndicatorPrefsState {
  favorites: string[];
  recent: string[];
  loaded: boolean;
}

export const initialIndicatorPrefs: IndicatorPrefsState = { favorites: [], recent: [], loaded: false };

const MAX_RECENT = 10;
const ids = (raw: unknown, max: number): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((t): t is string => typeof t === "string" && !!getIndicator(t)))].slice(0, max) : [];

/** Validate stored preferences: unknown indicator ids are dropped. */
export function sanitizeIndicatorPrefs(raw: unknown): IndicatorPrefsState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { favorites: ids(r.favorites, 200), recent: ids(r.recent, MAX_RECENT), loaded: true };
}

const indicatorPrefsSlice = createSlice({
  name: "indicatorPrefs",
  initialState: initialIndicatorPrefs,
  reducers: {
    indicatorPrefsLoaded: (_state, action: PayloadAction<IndicatorPrefsState>) => action.payload,
    toggleFavoriteIndicator(state, action: PayloadAction<string>) {
      const i = state.favorites.indexOf(action.payload);
      if (i >= 0) state.favorites.splice(i, 1);
      else state.favorites.push(action.payload);
    },
    /** Called whenever an indicator is added from the library. */
    indicatorUsed(state, action: PayloadAction<string>) {
      state.recent = [action.payload, ...state.recent.filter((id) => id !== action.payload)].slice(0, MAX_RECENT);
    },
  },
});

export const { indicatorPrefsLoaded, toggleFavoriteIndicator, indicatorUsed } = indicatorPrefsSlice.actions;
export default indicatorPrefsSlice.reducer;
