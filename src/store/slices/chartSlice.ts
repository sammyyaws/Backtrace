import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { DEFAULT_INSTRUMENT_ID } from "@/lib/market/instruments";
import type { Timeframe } from "@/lib/market/timeframes";
import { DEFAULT_CHART_TYPE, type ChartTypeId } from "@/lib/chart-types";
import { workspaceApplied } from "../actions";

export type PriceScaleMode = "regular" | "log";

export interface ChartState {
  instrumentId: string;
  timeframe: Timeframe;
  chartType: ChartTypeId;
  priceScaleMode: PriceScaleMode;
}

export const initialChartState: ChartState = {
  instrumentId: DEFAULT_INSTRUMENT_ID,
  timeframe: "1H",
  chartType: DEFAULT_CHART_TYPE,
  priceScaleMode: "regular",
};

const chartSlice = createSlice({
  name: "chart",
  initialState: initialChartState,
  reducers: {
    setInstrument(state, action: PayloadAction<string>) {
      state.instrumentId = action.payload;
    },
    setTimeframe(state, action: PayloadAction<Timeframe>) {
      state.timeframe = action.payload;
    },
    setChartType(state, action: PayloadAction<ChartTypeId>) {
      state.chartType = action.payload;
    },
    togglePriceScaleMode(state) {
      state.priceScaleMode = state.priceScaleMode === "log" ? "regular" : "log";
    },
  },
  extraReducers: (builder) => {
    builder.addCase(workspaceApplied, (_state, action) => action.payload.chart);
  },
});

export const { setInstrument, setTimeframe, setChartType, togglePriceScaleMode } = chartSlice.actions;
export default chartSlice.reducer;
