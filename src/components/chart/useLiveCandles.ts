"use client";

import { useEffect, useRef, useState } from "react";
import { getInstrument } from "@/lib/market/instruments";
import { mergeLiveCandle, subscribeLiveCandles, type LiveStatus } from "@/lib/market/live";
import type { Timeframe } from "@/lib/market/timeframes";
import type { Candle, LiveQuote } from "@/lib/market/types";
import { marketApi } from "@/store/api/marketApi";
import { useAppDispatch, useAppStore } from "@/store/hooks";

/** Live updates are applied at most this often (each one redraws the chart and its indicators). */
const FLUSH_MS = 150;
/** Bid/ask updates reach React at most this often. */
const QUOTE_MS = 250;

interface Options {
  instrumentId: string;
  timeframe: Timeframe;
  /** True once the history for this instrument and timeframe has loaded. */
  ready: boolean;
  /** Reload the history (after a gap in the live data). */
  refetch: () => void;
}

export interface LiveState {
  status: LiveStatus | null;
  /** Latest price with bid and ask, when the feed streams them (Deriv through the backend). */
  quote: LiveQuote | null;
}

/**
 * Keeps the loaded candles current: live bars are merged into the RTK Query cache entry the chart reads,
 * so the chart, OHLC legend, indicators and drawings all see them. Returns the live status for display,
 * and the latest bid/ask for the chart's price lines.
 */
export function useLiveCandles({ instrumentId, timeframe, ready, refetch }: Options): LiveState {
  const dispatch = useAppDispatch();
  const store = useAppStore();
  // Tagged with the subscription it came from, so a status never outlives its instrument/timeframe.
  const [tagged, setTagged] = useState<{ key: string; status: LiveStatus } | null>(null);
  const [taggedQuote, setTaggedQuote] = useState<{ key: string; quote: LiveQuote } | null>(null);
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
    let latestQuote: LiveQuote | null = null;
    let quoteTimer: ReturnType<typeof setTimeout> | null = null;
    const flushQuote = () => {
      quoteTimer = null;
      if (latestQuote) setTaggedQuote({ key: subscription, quote: latestQuote });
    };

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
        onQuote: (quote) => {
          latestQuote = quote;
          quoteTimer ??= setTimeout(flushQuote, QUOTE_MS);
        },
      },
      () => select(store.getState()).data?.at(-1),
    );

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
      if (quoteTimer) clearTimeout(quoteTimer);
    };
  }, [instrumentId, timeframe, ready, dispatch, store]);

  const instrument = getInstrument(instrumentId);
  if (!ready || instrument?.status !== "active") return { status: null, quote: null };
  return {
    status: tagged?.key === key ? tagged.status : null,
    quote: taggedQuote?.key === key ? taggedQuote.quote : null,
  };
}
