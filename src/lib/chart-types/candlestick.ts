import { CandlestickSeries, type UTCTimestamp } from "lightweight-charts";
import { MdCandlestickChart } from "react-icons/md";
import type { ChartPalette } from "@/config/theme";
import type { Candle } from "@/lib/market/types";
import { defineChartType } from "./types";

export const candleColors = (p: ChartPalette) => ({
  upColor: p.up,
  downColor: p.down,
  wickUpColor: p.wickUp ?? p.up,
  wickDownColor: p.wickDown ?? p.down,
  borderVisible: p.borderUp !== undefined || p.borderDown !== undefined,
  borderUpColor: p.borderUp ?? p.up,
  borderDownColor: p.borderDown ?? p.down,
});

export const toOhlcData = (candles: readonly Candle[]) =>
  candles.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close }));

export const candlestick = defineChartType({
  id: "candlestick",
  label: "Candlesticks",
  icon: MdCandlestickChart,
  mount(chart, { palette, priceFormat }) {
    const series = chart.addSeries(CandlestickSeries, { ...candleColors(palette), priceFormat });
    return {
      series,
      setCandles: (candles) => series.setData(toOhlcData(candles)),
      updateLast: (candles) => {
        const last = candles.at(-1);
        if (last) series.update(toOhlcData([last])[0]);
      },
    };
  },
});
