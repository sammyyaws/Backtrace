import { CandlestickSeries } from "lightweight-charts";
import { MdWaterfallChart } from "react-icons/md";
import { toHeikinAshi } from "@/lib/market/heikinAshi";
import { candleColors, toOhlcData } from "./candlestick";
import { defineChartType } from "./types";

/** Example of a chart type that transforms candles before drawing them. */
export const heikinAshi = defineChartType({
  id: "heikinAshi",
  label: "Heikin Ashi",
  icon: MdWaterfallChart,
  mount(chart, { palette, priceFormat }) {
    const series = chart.addSeries(CandlestickSeries, { ...candleColors(palette), priceFormat });
    return {
      series,
      setCandles: (candles) => series.setData(toOhlcData(toHeikinAshi(candles))),
    };
  },
});
