"use client";

import BrandMark from "@/components/brand/BrandMark";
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
import { useAppDispatch, useAppSelector, useAppStore } from "@/store/hooks";
import { togglePriceScaleMode } from "@/store/slices/chartSlice";
import { chartOptions } from "./chartOptions";
import OhlcLegend from "./OhlcLegend";
import ChartControl from "./ChartControl";
import { DrawingController } from "./drawing/DrawingController";
import { DrawingEngine } from "./drawing/DrawingEngine";
import { IndicatorChartAdapter } from "./indicators/IndicatorChartAdapter";
import IndicatorLegends from "./indicators/IndicatorLegends";
import { useBidAskLines } from "./useBidAskLines";
import { useTradeLines } from "./useTradeLines";
import { setActiveChart } from "@/lib/chart/activeChart";
import { useLiveCandles } from "./useLiveCandles";
import ReplayBar from "./ReplayBar";
import { useOlderHistory } from "./useOlderHistory";
import SessionBar from "@/components/backtesting/SessionBar";
import { barForDate, REPLAY_CONTEXT_BARS, replayCandles } from "@/lib/replay";
import { timeframeSeconds } from "@/lib/market/timeframes";
import { DEFAULT_CANDLE_LIMIT } from "@/lib/market/service";
import { reanchorSession, setReplayCursor } from "@/store/slices/replaySlice";

/**
 * Hosts the Lightweight Charts instance. Chart types come from the registry in
 * lib/chart-types, so this file doesn't change when new types are added.
 */
/** Times an empty session chart asks for its history again (every 4 s) before saying there is none. */
const SESSION_RETRIES = 15;

export default function ChartCanvas() {
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mountedRef = useRef<MountedSeries | null>(null);
  /** Drawing engine: paints drawings inside the chart and handles drawing gestures (components/chart/drawing). */
  const engineRef = useRef<DrawingEngine | null>(null);
  /** Indicator engine: calculators, series, panes and legends (components/chart/indicators). */
  const [indicators, setIndicators] = useState<IndicatorChartAdapter | null>(null);
  const indicatorsRef = useRef<IndicatorChartAdapter | null>(null);

  const { instrumentId, timeframe, chartType, priceScaleMode } = useAppSelector((s) => s.chart);
  const pointerMode = useAppSelector((s) => s.tools.pointerMode);
  const theme = useAppSelector((s) => s.ui.theme);
  const appearance = useAppSelector((s) => s.appearance);
  const palette = useMemo(() => resolvePalette(theme, appearance), [theme, appearance]);
  const instrument = getInstrument(instrumentId);

  const replay = useAppSelector((s) => s.replay);
  const inSession = replay.session !== null;
  // Replay from a date: history from shortly before that date instead of the latest bars.
  const replayFrom =
    replay.active && replay.startDate !== null ? replay.startDate - REPLAY_CONTEXT_BARS * (timeframeSeconds(timeframe) ?? 60) : undefined;
  const candleArgs = replayFrom !== undefined ? { instrumentId, timeframe, start: replayFrom } : { instrumentId, timeframe };
  const { data: allCandles, currentData, isFetching, error, refetch } = useGetCandlesQuery(candleArgs);
  // Scrolling back past the oldest loaded bar loads the history before it.
  // Bar replay: only the bars up to the replay cursor are shown (and fed to indicators and drawings).
  // In a backtesting session the cut comes from the session clock: only bars that had closed by then
  // (open time + timeframe <= clock), so a higher timeframe never shows a bar that is still forming.
  const tfSeconds = timeframeSeconds(timeframe) ?? 60;
  const cut = replay.session && replay.clock !== null ? replay.clock - tfSeconds : replay.cursor;
  const replaying = replay.active && !replay.selecting && cut !== null;
  const candles = useMemo(
    () => (replaying && allCandles ? (replayCandles(allCandles, cut) as typeof allCandles) : allCandles),
    [replaying, allCandles, cut],
  );
  // A session on history that is still downloading (an older date the server hasn't stored yet): ask
  // again every few seconds, for about a minute, instead of saying there is no data.
  const sessionEmpty = inSession && !isFetching && !error && (candles?.length ?? 0) === 0;
  // Counted per symbol, timeframe and load date, so a new load starts the count again.
  const retryKey = `${instrumentId}|${timeframe}|${replay.startDate ?? ""}`;
  const [retry, setRetry] = useState({ key: retryKey, n: 0 });
  const retries = retry.key === retryKey ? retry.n : 0;
  useEffect(() => {
    if (!sessionEmpty || retries >= SESSION_RETRIES) return;
    const timer = setTimeout(() => {
      setRetry({ key: retryKey, n: retries + 1 });
      refetch();
    }, 4000);
    return () => clearTimeout(timer);
  }, [sessionEmpty, retries, retryKey, refetch]);

  // Live updates are merged into the cached candles above, so everything below redraws from one list.
  const { status: live, quote: liveQuote } = useLiveCandles({ instrumentId, timeframe, ready: !!currentData, refetch });
  // The main series, as state too, so the bid/ask lines move to it whenever it is re-created.
  const [mainSeries, setMainSeries] = useState<MountedSeries["series"] | null>(null);
  // Scrolling back past the oldest loaded bar loads the history before it.
  const { loadingOlder, startOfHistory } = useOlderHistory(chartRef, candleArgs, allCandles, mainSeries);

  // Candle shown in the OHLC legend: hovered one, else the latest.
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const byTime = useMemo(() => new Map(candles?.map((c) => [c.time, c]) ?? []), [candles]);
  const legendCandle = (hoverTime !== null ? byTime.get(hoverTime) : undefined) ?? candles?.at(-1);

  // Create the chart once.
  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, { autoSize: true });
    chartRef.current = chart;
    setActiveChart(chart);

    const onMove = (p: MouseEventParams) => setHoverTime(p.time !== undefined ? (p.time as number) : null);
    chart.subscribeCrosshairMove(onMove);

    const engine = new DrawingEngine(store);
    const controller = new DrawingController(engine, containerRef.current);
    controller.start();
    engineRef.current = engine;

    const adapter = new IndicatorChartAdapter(chart, store, containerRef.current);
    adapter.start();
    indicatorsRef.current = adapter;
    setIndicators(adapter);

    return () => {
      adapter.dispose();
      indicatorsRef.current = null;
      setIndicators(null);
      controller.stop();
      engine.dispose();
      engineRef.current = null;
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
      setActiveChart(null);
      mountedRef.current = null;
    };
  }, [store]);

  // Replay from a date: once its history has loaded, start on the date's bar.
  useEffect(() => {
    if (!replay.active || inSession || replay.startDate === null || replay.cursor !== null || !currentData?.length) return;
    const bar = barForDate(currentData, replay.startDate);
    if (bar !== null) dispatch(setReplayCursor(bar));
  }, [replay.active, inSession, replay.startDate, replay.cursor, currentData, dispatch]);

  // Session: when the clock runs past the loaded history (and there was more to load), load again
  // from the clock. A window that came back short means the source has nothing later: no reload.
  useEffect(() => {
    if (!replay.session || replay.clock === null || !currentData?.length) return;
    const last = currentData[currentData.length - 1].time;
    const full = currentData.length >= DEFAULT_CANDLE_LIMIT * 0.9;
    if (full && replay.clock > last + tfSeconds) dispatch(reanchorSession());
  }, [replay.session, replay.clock, currentData, tfSeconds, dispatch]);

  // Replay start: while choosing, a click on the chart picks the bar to start from.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !replay.selecting) return;
    const onClick = (p: MouseEventParams) => {
      if (p.time !== undefined) dispatch(setReplayCursor(p.time as number));
    };
    chart.subscribeClick(onClick);
    return () => chart.unsubscribeClick(onClick);
  }, [replay.selecting, dispatch]);

  // Once a start is chosen, frame the bars just before it (the replay edge on the right).
  const shownCountRef = useRef(0);
  useEffect(() => {
    shownCountRef.current = candles?.length ?? 0;
  }, [candles]);
  useEffect(() => {
    if (!replaying) return;
    const n = shownCountRef.current;
    if (n > 0) chartRef.current?.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 120), to: n + 8 });
    // Only when replay starts or its start is chosen again, not on every step.
  }, [replaying, replay.selecting, replay.startDate]);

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
    // The series is re-created on type/instrument/theme change, so drawings re-attach every time.
    engineRef.current?.attach(chart, mountedRef.current.series);
    // Indicators are re-created after the candles so they draw on top of them.
    indicatorsRef.current?.setMainSeries(mountedRef.current.series);
    setMainSeries(mountedRef.current.series);
  }, [chartType, instrument, palette]);

  useBidAskLines(mainSeries, appearance.bidAskVisible && !replay.active ? liveQuote : null, palette);
  const tradePositions = useAppSelector((s) => s.backtest.positions);
  const tradeOrders = useAppSelector((s) => s.backtest.orders);
  useTradeLines(mainSeries, instrumentId, tradePositions, tradeOrders, palette, replay.session !== null);

  // Indicator inputs: the candles they calculate on, and the instrument's price decimals.
  useEffect(() => {
    indicatorsRef.current?.setMarket({ candles: candles ?? [], instrumentId, timeframe, pricePrecision: instrument?.pricePrecision ?? 2 });
  }, [candles, instrumentId, timeframe, instrument, indicators]);

  // Drawing engine inputs: candles (for time mapping and magnet), price format, colours for handles.
  useEffect(() => {
    engineRef.current?.setCandles(candles ?? []);
  }, [candles]);
  useEffect(() => {
    engineRef.current?.setPrecision(instrument?.pricePrecision ?? 2);
  }, [instrument]);
  useEffect(() => {
    engineRef.current?.setPalette({ background: palette.background, accent: palette.selection });
  }, [palette]);

  // Data. A live update (same dataset, last bar changed or one bar added) redraws only the last point,
  // which keeps the user's zoom and scroll; anything else replaces the data.
  const drawnRef = useRef<{ mounted: MountedSeries | null; key: string; length: number; first?: number; last?: number }>({
    mounted: null,
    key: "",
    length: 0,
  });
  useEffect(() => {
    const mounted = mountedRef.current;
    if (!mounted) return;
    const list = candles ?? [];
    const key = `${instrumentId}|${timeframe}`;
    const prev = drawnRef.current;
    const n = list.length;
    const sameSeries = prev.mounted === mounted && prev.key === key && n > 0 && prev.first === list[0].time;
    const lastChanged = n > 0 && n === prev.length && list[n - 1].time === prev.last;
    const barAdded = n > 1 && n === prev.length + 1 && list[n - 2].time === prev.last;
    if (sameSeries && (lastChanged || barAdded)) mounted.updateLast(list);
    else mounted.setCandles(list);
    drawnRef.current = { mounted, key, length: n, first: list[0]?.time, last: list[n - 1]?.time };
  }, [candles, chartType, instrument, palette, instrumentId, timeframe]);

  // Fit when a new dataset (instrument/timeframe) arrives; not on live updates, which keep the user's view.
  const fittedRef = useRef("");
  useEffect(() => {
    const key = `${instrumentId}|${timeframe}`;
    if (currentData?.length && fittedRef.current !== key) {
      chartRef.current?.timeScale().fitContent();
      fittedRef.current = key;
    }
  }, [currentData, instrumentId, timeframe]);

  return (
    // `isolate`: the chart library gives its pane separators a high z-index; keep that inside the chart
    // so dialogs and menus always open above it.
    <div className="relative isolate h-full w-full">
      <div ref={containerRef} className="absolute inset-0" />

      {(loadingOlder || startOfHistory) && (
        <div className="pointer-events-none absolute left-3 top-9 z-10 rounded bg-panel/90 px-2 py-0.5 text-[11px] text-muted max-md:top-12">
          {loadingOlder ? "Loading older history…" : "Start of this source's history"}
        </div>
      )}

      {/* SaysTicks watermark, where the library's TradingView logo used to sit. */}
      <BrandMark height={20} className="pointer-events-none absolute bottom-9 left-3 z-[5] opacity-60" />

      <OhlcLegend instrument={instrument} timeframe={timeframe} candle={legendCandle} palette={palette} live={replay.active ? null : live} />
      {replay.session ? (
        <SessionBar hasData={(candles?.length ?? 0) > 0} loading={isFetching || (sessionEmpty && retries < SESSION_RETRIES)} />
      ) : (
        <ReplayBar candles={allCandles ?? []} precision={instrument?.pricePrecision ?? 2} />
      )}
      {indicators && <IndicatorLegends adapter={indicators} />}

      {((isFetching && !currentData) || error) && (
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
