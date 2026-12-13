"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CrosshairMode,
  PriceScaleMode,
  createChart,
  type IChartApi,
  type MouseEventParams,
} from "lightweight-charts";
import { MdCenterFocusStrong, MdLastPage } from "react-icons/md";
import { resolvePalette } from "@/lib/appearance";
import { getChartType, type MountedSeries } from "@/lib/chart-types";
import { getInstrument } from "@/lib/market/instruments";
import { useGetCandlesQuery } from "@/store/api/marketApi";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { togglePriceScaleMode } from "@/store/slices/chartSlice";
import { chartOptions } from "./chartOptions";
import OhlcLegend from "./OhlcLegend";
import ChartControl from "./ChartControl";

/**
 * Hosts the Lightweight Charts instance. Chart types come from the registry in
 * lib/chart-types, so this file doesn't change when new types are added.
 */
export default function ChartCanvas() {
  const dispatch = useAppDispatch();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mountedRef = useRef<MountedSeries | null>(null);

  const { instrumentId, timeframe, chartType, priceScaleMode } = useAppSelector((s) => s.chart);
  const pointerMode = useAppSelector((s) => s.tools.pointerMode);
  const theme = useAppSelector((s) => s.ui.theme);
  const appearance = useAppSelector((s) => s.appearance);
  const palette = useMemo(() => resolvePalette(theme, appearance), [theme, appearance]);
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
      mountedRef.current = null;
    };
  }, []);

  // Theme and appearance settings.
  useEffect(() => {
    chartRef.current?.applyOptions(chartOptions(palette, appearance));
  }, [palette, appearance]);

  // Pointer mode (left toolbar).
  useEffect(() => {
    chartRef.current?.applyOptions({
      crosshair: { mode: pointerMode === "cursor" ? CrosshairMode.Hidden : CrosshairMode.Normal },
    });
  }, [pointerMode]);

  // Price scale mode.
  useEffect(() => {
    chartRef.current?.priceScale("right").applyOptions({
      mode: priceScaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
    });
  }, [priceScaleMode]);

  // Mount the active chart type's series (re-mounted on type, instrument or theme change).
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (mountedRef.current) chart.removeSeries(mountedRef.current.series);

    mountedRef.current = getChartType(chartType).mount(chart, {
      palette,
      priceFormat: {
        type: "price",
        precision: instrument?.pricePrecision ?? 2,
        minMove: instrument?.tickSize ?? 0.01,
      },
    });
  }, [chartType, instrument, palette]);

  // Data.
  useEffect(() => {
    mountedRef.current?.setCandles(candles ?? []);
  }, [candles, chartType, instrument, palette]);

  // Fit when a new dataset (instrument/timeframe) arrives.
  useEffect(() => {
    if (candles?.length) chartRef.current?.timeScale().fitContent();
  }, [candles]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="absolute inset-0" />

      <OhlcLegend instrument={instrument} timeframe={timeframe} candle={legendCandle} palette={palette} />

      {(isFetching || error) && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-sm text-muted">
          {error ? String(error) : "Loading chart…"}
        </div>
      )}

      <div className="absolute bottom-8 right-16 z-10 flex gap-1 rounded border border-line bg-panel/90 p-0.5 shadow">
        <ChartControl label="Reset chart view" onClick={() => chartRef.current?.timeScale().fitContent()}>
          <MdCenterFocusStrong size={16} />
        </ChartControl>
        <ChartControl label="Go to latest candle" onClick={() => chartRef.current?.timeScale().scrollToRealTime()}>
          <MdLastPage size={16} />
        </ChartControl>
        <ChartControl
          label="Logarithmic price scale"
          active={priceScaleMode === "log"}
          onClick={() => dispatch(togglePriceScaleMode())}
        >
          LOG
        </ChartControl>
      </div>
    </div>
  );
}
