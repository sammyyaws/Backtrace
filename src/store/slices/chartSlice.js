import { createSlice } from "@reduxjs/toolkit";

// Chart UI state shared across the navbar, chart frame and sidebar.
const initialState = {
  symbol: "BTCUSDT",
  interval: "1h", // 1m, 5m, 15m, 1h, 4h, 1d ...
  chartType: "candlestick", // candlestick | line | area
};

const chartSlice = createSlice({
  name: "chart",
  initialState,
  reducers: {
    setSymbol(state, action) {
      state.symbol = action.payload;
    },
    setInterval(state, action) {
      state.interval = action.payload;
    },
    setChartType(state, action) {
      state.chartType = action.payload;
    },
  },
});

export const { setSymbol, setInterval, setChartType } = chartSlice.actions;

export const selectSymbol = (state) => state.chart.symbol;
export const selectInterval = (state) => state.chart.interval;
export const selectChartType = (state) => state.chart.chartType;

export default chartSlice.reducer;
