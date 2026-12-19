"use client";

import type { IChartApi, LogicalRange } from "lightweight-charts";
import { useEffect, useRef, useState, type RefObject } from "react";
import { loadCandles, type LoadCandlesArgs } from "@/lib/market/service";
import type { Candle } from "@/lib/market/types";
import { useAppDispatch } from "@/store/hooks";
import { marketApi } from "@/store/api/marketApi";

/** Load more when fewer than this many bars are left to the left of the view. */
const NEAR_START = 40;
/** Bars per older page. */
const PAGE = 2000;
/** Stop growing the history past this many bars (drawing and indicators slow down beyond it). */
const MAX_BARS = 60_000;

/** Merge an older page into a list (sorted by time, one bar per time). */
export function prependOlder(list: readonly Candle[], older: readonly Candle[]): Candle[] {
  const first = list[0]?.time ?? Infinity;
  const add = older.filter((c) => c.time < first);
  return add.length ? [...add, ...list] : [...list];
}

/**
 * Scroll back for more: when the view reaches the oldest loaded bar, the bars before it are fetched and
 * added to the cached history, until the source has nothing older (or MAX_BARS is reached).
 * Returns whether a page is loading and whether the start of the source's history was reached.
 */
export function useOlderHistory(
  chartRef: RefObject<IChartApi | null>,
  args: LoadCandlesArgs,
  candles: readonly Candle[] | undefined,
  /** Changes once the chart exists (its main series), so the range listener is attached after it. */
  chartReady: unknown,
) {
  const dispatch = useAppDispatch();
  const key = `${args.instrumentId}|${args.timeframe}|${args.start ?? ""}`;
  const [state, setState] = useState({ key, loading: false, done: false });
  const current = state.key === key ? state : { key, loading: false, done: false };
  // Whether the view is at the oldest loaded bar (the "start of history" note shows only then).
  const [atStart, setAtStart] = useState(false);

  const live = useRef({ args, candles, current, key });
  useEffect(() => {
    live.current = { args, candles, current, key };
  });

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const onRange = (range: LogicalRange | null) => {
      const { args, candles, current, key } = live.current;
      setAtStart(!!range && range.from <= NEAR_START);
      if (!range || range.from > NEAR_START || current.loading || current.done) return;
      const oldest = candles?.[0]?.time;
      if (oldest === undefined) return;
      if ((candles?.length ?? 0) >= MAX_BARS) return setState({ key, loading: false, done: true });
      setState({ key, loading: true, done: false });
      loadCandles({ instrumentId: args.instrumentId, timeframe: args.timeframe, limit: PAGE, before: oldest })
        .then((page) => {
          const older = page.filter((c) => c.time < oldest);
          if (older.length) dispatch(marketApi.util.updateQueryData("getCandles", args, (draft) => prependOlder(draft, older)));
          setState((s) => (s.key === key ? { key, loading: false, done: older.length === 0 } : s));
        })
        .catch(() => setState((s) => (s.key === key ? { key, loading: false, done: true } : s)));
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    return () => chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
  }, [chartRef, chartReady, dispatch]);

  return { loadingOlder: current.loading, startOfHistory: current.done && atStart };
}
