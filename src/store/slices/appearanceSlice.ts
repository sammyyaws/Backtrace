import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { Theme } from "@/config/theme";
import { DEFAULT_APPEARANCE, type AppearanceState, type ColorKey } from "@/lib/appearance";
import { workspaceApplied } from "../actions";

type Toggles = Omit<AppearanceState, "colors">;

const appearanceSlice = createSlice({
  name: "appearance",
  initialState: DEFAULT_APPEARANCE,
  reducers: {
    setColor(state, action: PayloadAction<{ theme: Theme; key: ColorKey; value: string }>) {
      const { theme, key, value } = action.payload;
      state.colors[theme] = { ...state.colors[theme], [key]: value };
    },
    /** Update any non-colour option (grid, crosshair style, scales, spacing...). */
    updateAppearance(state, action: PayloadAction<Partial<Toggles>>) {
      Object.assign(state, action.payload);
    },
    resetAppearance() {
      return DEFAULT_APPEARANCE;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(workspaceApplied, (_state, action) => action.payload.appearance);
  },
});

export const { setColor, updateAppearance, resetAppearance } = appearanceSlice.actions;
export default appearanceSlice.reducer;
