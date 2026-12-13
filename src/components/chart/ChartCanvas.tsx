"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarSeries,
  CandlestickSeries,
  LineSeries,
  PriceScaleMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type UTCTimestamp,
} from "lightweight-charts";
import { MdCenterFocusStrong, MdLastPage } from "react-icons/md";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { togglePriceScaleMode } from "@/store/slices/chartSlice";
import { useGetCandlesQuery } from "@/store/api/marketApi";
import { getInstrument } from "@/lib/market/instruments";
import { toHeikinAshi } from "@/lib/market/heikinAshi";
import type { Candle, ChartType } from "@/lib/market/types";
import { CANDLE_COLORS, chartThemeOptions } from "./chartTheme";
import OhlcLegend from "./OhlcLegend";

function addSeries(chart: IChartApi, type: ChartType): ISeriesApi<SeriesType> {
  const ohlc = {
    upColor: CANDLE_COLORS.up,
    downColor: CANDLE_COLORS.down,
  };
  switch (type) {
    case "bar":
      return chart.addSeries(BarSeries, ohlc);
    case "line":
      return chart.addSeries(LineSeries, { color: "#3b82f6", lineWidth: 2 });
    default: // candlestick, heikinAshi
      return chart.addSeries(CandlestickSeries, {
        ...ohlc,
        wickUpColor: CANDLE_COLORS.up,
        wickDownColor: CANDLE_COLORS.down,
        borderVisible: false,
      });
  }
}

function toSeriesData(candles: Candle[], type: ChartType) {
  const source = type === "heikinAshi" ? toHeikinAshi(candles) : candles;
  if (type === "line") {
    return source.map((c) => ({ time: c.time as UTCTimestamp, value: c.close }));
  }
  return source.map((c) => ({ ...c, time: c.time as UTCTimestamp }));
}

export default function ChartCanvas() {
  const dispatch = useAppDispatch();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<SeriesType> | null>(null);

  const { instrumentId, timeframe, chartType, priceScaleMode } = useAppSelector((s) => s.chart);
  const theme = useAppSelector((s) => s.ui.theme);
  const instrument = getInstrument(instrumentId);

  const { data: candles, isFetching, error } = useGetCandlesQuery({ instrumentId, timeframe });

  // Candle shown in the OHLC legend: hovered one, else the latest.
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const byTime = useMemo(() => new Map(candles?.map((c) => [c.time, c]) ?? []), [candles]);
  const legendCandle = (hoverTime !== null ? byTime.get(hoverTime) : undefined) ?? candles?.at(-1);

  // Create the chart once.
  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, { autoSize: true });
    chartRef.current = chart;

    const onMove = (p: MouseEventParams) => setHoverTime(p.time !== undefined ? (p.time as number) : null);
    chart.subscribeCrosshairMove(onMove);

    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, []);

  // Theme.
  useEffect(() => {
    chartRef.current?.applyOptions(chartThemeOptions(theme));
  }, [theme]);

  // Price scale mode.
  useEffect(() => {
    chartRef.current?.priceScale("right").applyOptions({
      mode: priceScaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
  }, [priceScaleMode]);

  // Series type + data.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (seriesRef.current) chart.removeSeries(seriesRef.current);

    const series = addSeries(chart, chartType);
    if (instrument) {
      series.applyOptions({
        priceFormat: { type: "price", precision: instrument.pricePrecision, minMove: instrument.tickSize },
      });
    }
    series.setData(candles ? toSeriesData(candles, chartType) : []);
    seriesRef.current = series;
  }, [chartType, candles, instrument]);

  // Fit when a new dataset (instrument/timeframe) arrives.
  useEffect(() => {
    if (candles?.length) chartRef.current?.timeScale().fitContent();
  }, [candles]);

  const btn =
    "rounded px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100";

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="absolute inset-0" />

      <OhlcLegend instrument={instrument} timeframe={timeframe} candle={legendCandle} />

      {(isFetching || error) && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-sm text-slate-500">
          {error ? String(error) : "Loading chart…"}
        </div>
      )}

      <div className="absolute bottom-8 right-16 z-10 flex gap-1 rounded bg-white/80 p-0.5 shadow dark:bg-slate-900/80">
        <button className={btn} title="Reset chart view" onClick={() => chartRef.current?.timeScale().fitContent()}>
          <MdCenterFocusStrong size={16} />
        </button>
        <button className={btn} title="Go to latest candle" onClick={() => chartRef.current?.timeScale().scrollToRealTime()}>
          <MdLastPage size={16} />
        </button>
        <button
          className={`${btn} ${priceScaleMode === "log" ? "text-sky-500 dark:text-sky-400" : ""}`}
          title="Logarithmic price scale"
          onClick={() => dispatch(togglePriceScaleMode())}
        >
          LOG
        </button>
      </div>
    </div>
  );
}
