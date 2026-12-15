import { LineSeries, type UTCTimestamp } from "lightweight-charts";
import { AiOutlineLineChart } from "react-icons/ai";
import type { Candle } from "@/lib/market/types";
import { defineChartType } from "./types";

export const toCloseData = (candles: readonly Candle[]) =>
  candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.close }));

export const line = defineChartType({
  id: "line",
  label: "Line",
  icon: AiOutlineLineChart,
  mount(chart, { palette, priceFormat }) {
    const series = chart.addSeries(LineSeries, { color: palette.line, lineWidth: 2, priceFormat });
    return {
      series,
      setCandles: (candles) => series.setData(toCloseData(candles)),
      updateLast: (candles) => {
        const last = candles.at(-1);
        if (last) series.update(toCloseData([last])[0]);
      },
    };
  },
});
