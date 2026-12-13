"use client";

import { useEffect, useRef } from "react";
import { useSelector } from "react-redux";
import {
  AreaSeries,
  CandlestickSeries,
  LineSeries,
  createChart,
} from "lightweight-charts";
import { ChartFrameClass } from "../styles/ChartFrameClass";
import { useGetCandlesQuery } from "@/store/api/marketApi";
import {
  selectChartType,
  selectInterval,
  selectSymbol,
} from "@/store/slices/chartSlice";

// series definition + options for each chart type
const SERIES = {
  candlestick: {
    type: CandlestickSeries,
    options: {
      upColor: "#4284f5",
      downColor: "#f54242",
      wickUpColor: "#08080d",
      wickDownColor: "#08080d",
      borderVisible: false,
    },
  },
  line: { type: LineSeries, options: { color: "#4284f5", lineWidth: 2 } },
  area: {
    type: AreaSeries,
    options: {
      lineColor: "#4284f5",
      topColor: "rgba(66,132,245,0.4)",
      bottomColor: "rgba(66,132,245,0.02)",
    },
  },
};

// line/area series only take { time, value }
const toSeriesData = (candles, chartType) =>
  chartType === "candlestick"
    ? candles
    : candles.map(({ time, close }) => ({ time, value: close }));

function Chartframe() {
  // reference the dom node that holds the chart
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);

  const symbol = useSelector(selectSymbol);
  const interval = useSelector(selectInterval);
  const chartType = useSelector(selectChartType);

  const { data: candles, isLoading, isError } = useGetCandlesQuery({
    symbol,
    interval,
  });

  // create the chart once; autoSize handles resizing
  useEffect(() => {
    if (!containerRef.current) return;

    const chart = createChart(containerRef.current, {
      autoSize: true,
      layout: { background: { type: "solid", color: "white" } },
      timeScale: { timeVisible: true },
    });
    chartRef.current = chart;

    return () => {
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  // swap the series whenever the chart type changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    if (seriesRef.current) chart.removeSeries(seriesRef.current);
    const { type, options } = SERIES[chartType] ?? SERIES.candlestick;
    seriesRef.current = chart.addSeries(type, options);

    if (candles) {
      seriesRef.current.setData(toSeriesData(candles, chartType));
    }
  }, [chartType, candles]);

  // fit the view when a new symbol/interval dataset arrives
  useEffect(() => {
    if (candles) chartRef.current?.timeScale().fitContent();
  }, [candles]);

  return (
    <div className={`${ChartFrameClass} relative`} ref={containerRef}>
      {(isLoading || isError) && (
        <div className="absolute inset-0 z-10 flex items-center justify-center text-slate-500">
          {isLoading ? "Loading chart…" : "Could not load market data"}
        </div>
      )}
    </div>
  );
}

export default Chartframe;
