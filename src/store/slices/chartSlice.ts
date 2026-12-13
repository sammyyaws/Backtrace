import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { DEFAULT_INSTRUMENT_ID } from "@/lib/market/instruments";
import type { Timeframe } from "@/lib/market/timeframes";
import type { ChartType } from "@/lib/market/types";

export type PriceScaleMode = "regular" | "log";

export interface ChartState {
  instrumentId: string;
  timeframe: Timeframe;
  chartType: ChartType;
  priceScaleMode: PriceScaleMode;
}

const initialState: ChartState = {
  instrumentId: DEFAULT_INSTRUMENT_ID,
  timeframe: "1H",
  chartType: "candlestick",
  priceScaleMode: "regular",
};

const chartSlice = createSlice({
  name: "chart",
  initialState,
  reducers: {
    setInstrument(state, action: PayloadAction<string>) {
      state.instrumentId = action.payload;
    },
    setTimeframe(state, action: PayloadAction<Timeframe>) {
      state.timeframe = action.payload;
    },
    setChartType(state, action: PayloadAction<ChartType>) {
      state.chartType = action.payload;
    },
    togglePriceScaleMode(state) {
      state.priceScaleMode = state.priceScaleMode === "log" ? "regular" : "log";
    },
  },
});

export const { setInstrument, setTimeframe, setChartType, togglePriceScaleMode } = chartSlice.actions;
export default chartSlice.reducer;
