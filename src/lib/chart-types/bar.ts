import { BarSeries } from "lightweight-charts";
import { MdBarChart } from "react-icons/md";
import type { ChartPalette } from "@/config/theme";
import { toOhlcData } from "./candlestick";
import { defineChartType } from "./types";

const colors = (p: ChartPalette) => ({ upColor: p.up, downColor: p.down });

export const bar = defineChartType({
  id: "bar",
  label: "OHLC bars",
  icon: MdBarChart,
  mount(chart, { palette, priceFormat }) {
    const series = chart.addSeries(BarSeries, { ...colors(palette), priceFormat });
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
