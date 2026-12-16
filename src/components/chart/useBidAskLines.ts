"use client";

import { LineStyle, type IPriceLine, type ISeriesApi, type SeriesType } from "lightweight-charts";
import { useEffect, useRef } from "react";
import type { ChartPalette } from "@/config/theme";
import type { LiveQuote } from "@/lib/market/types";

/**
 * Live bid and ask price lines on the main series, labelled on the price scale (like a trading
 * terminal). Shown only while the feed streams bid and ask (Deriv through the backend); hidden when
 * `quote` is null (no bid/ask, or turned off in chart settings). When the series is re-created the
 * lines go with it and are drawn again on the new one.
 */
export function useBidAskLines(series: ISeriesApi<SeriesType> | null, quote: LiveQuote | null, palette: ChartPalette) {
  const lines = useRef<{ series: ISeriesApi<SeriesType> | null; bid: IPriceLine | null; ask: IPriceLine | null }>({
    series: null,
    bid: null,
    ask: null,
  });

  useEffect(() => {
    const current = lines.current;
    // A re-created series took its lines with it.
    if (current.series !== series) lines.current = { series, bid: null, ask: null };
    const state = lines.current;
    if (!series) return;

    const sync = (side: "bid" | "ask", price: number | undefined) => {
      const existing = state[side];
      if (price === undefined) {
        if (existing) series.removePriceLine(existing);
        state[side] = null;
        return;
      }
      const color = side === "bid" ? palette.bid : palette.ask;
      if (existing) existing.applyOptions({ price, color });
      else
        state[side] = series.createPriceLine({
          price,
          color,
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: side === "bid" ? "Bid" : "Ask",
        });
    };
    sync("bid", quote?.bid);
    sync("ask", quote?.ask);
  }, [series, quote, palette]);
}
