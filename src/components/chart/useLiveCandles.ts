"use client";

import { useEffect, useRef, useState } from "react";
import { getInstrument } from "@/lib/market/instruments";
import { mergeLiveCandle, subscribeLiveCandles, type LiveStatus } from "@/lib/market/live";
import type { Timeframe } from "@/lib/market/timeframes";
import type { Candle } from "@/lib/market/types";
import { marketApi } from "@/store/api/marketApi";
import { useAppDispatch, useAppStore } from "@/store/hooks";

/** Live updates are applied at most this often (each one redraws the chart and its indicators). */
const FLUSH_MS = 150;

interface Options {
  instrumentId: string;
  timeframe: Timeframe;
  /** True once the history for this instrument and timeframe has loaded. */
  ready: boolean;
  /** Reload the history (after a gap in the live data). */
  refetch: () => void;
}

/**
 * Keeps the loaded candles current: live bars are merged into the RTK Query cache entry the chart reads,
 * so the chart, OHLC legend, indicators and drawings all see them. Returns the live status for display.
 */
export function useLiveCandles({ instrumentId, timeframe, ready, refetch }: Options): LiveStatus | null {
  const dispatch = useAppDispatch();
  const store = useAppStore();
  // Tagged with the subscription it came from, so a status never outlives its instrument/timeframe.
  const [tagged, setTagged] = useState<{ key: string; status: LiveStatus } | null>(null);
  const key = `${instrumentId}|${timeframe}`;
  const refetchRef = useRef(refetch);
  useEffect(() => {
    refetchRef.current = refetch;
  }, [refetch]);

  useEffect(() => {
    const instrument = getInstrument(instrumentId);
    if (!ready || !instrument || instrument.status !== "active") return;
    const subscription = `${instrumentId}|${timeframe}`;
    const args = { instrumentId, timeframe };
    const select = marketApi.endpoints.getCandles.select(args);
    let queue: Candle[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = () => {
      timer = null;
      const batch = queue;
      queue = [];
      let resync = false;
      dispatch(
        marketApi.util.updateQueryData("getCandles", args, (draft) => {
          for (const candle of batch) {
            if (mergeLiveCandle(draft, candle, timeframe) === "resync") {
              resync = true;
              break;
            }
          }
        }),
      );
      if (resync) refetchRef.current();
    };

    const unsubscribe = subscribeLiveCandles(
      instrument,
      timeframe,
      {
        onCandle: (candle) => {
          queue.push(candle);
          timer ??= setTimeout(flush, FLUSH_MS);
        },
        onStatus: (status) => setTagged({ key: subscription, status }),
        onResync: () => refetchRef.current(),
      },
      () => select(store.getState()).data?.at(-1),
    );

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [instrumentId, timeframe, ready, dispatch, store]);

  const instrument = getInstrument(instrumentId);
  if (!ready || instrument?.status !== "active" || tagged?.key !== key) return null;
  return tagged.status;
}
