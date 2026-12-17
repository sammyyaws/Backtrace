"use client";

import { LineStyle, type IPriceLine, type ISeriesApi, type SeriesType } from "lightweight-charts";
import { useEffect, useRef } from "react";
import type { Order, Trade } from "@/lib/api/backtesting";
import type { ChartPalette } from "@/config/theme";

interface LineSpec {
  key: string;
  price: number;
  color: string;
  style: LineStyle;
  title: string;
}

/** The lines for one symbol's open trades and pending orders. */
export function tradeLineSpecs(instrumentId: string, positions: Trade[], orders: Order[], palette: ChartPalette): LineSpec[] {
  const out: LineSpec[] = [];
  for (const p of positions) {
    if (p.instrumentId !== instrumentId) continue;
    const side = p.side === "buy" ? "Buy" : "Sell";
    out.push({ key: `p${p.trade}e`, price: p.entryPrice, color: palette.entry, style: LineStyle.Solid, title: `#${p.trade} ${side} ${p.remaining}` });
    if (p.stopLoss !== null) out.push({ key: `p${p.trade}s`, price: p.stopLoss, color: palette.stop, style: LineStyle.Dashed, title: `#${p.trade} SL` });
    if (p.takeProfit !== null) out.push({ key: `p${p.trade}t`, price: p.takeProfit, color: palette.target, style: LineStyle.Dashed, title: `#${p.trade} TP` });
  }
  for (const o of orders) {
    if (o.instrumentId !== instrumentId || o.price === null) continue;
    out.push({ key: `o${o.id}`, price: o.price, color: palette.order, style: LineStyle.Dotted, title: `${o.side === "buy" ? "Buy" : "Sell"} ${o.type} ${o.quantity}` });
    if (o.stopLoss !== null) out.push({ key: `o${o.id}s`, price: o.stopLoss, color: palette.stop, style: LineStyle.Dotted, title: "SL" });
    if (o.takeProfit !== null) out.push({ key: `o${o.id}t`, price: o.takeProfit, color: palette.target, style: LineStyle.Dotted, title: "TP" });
  }
  return out;
}

/**
 * Backtesting: price lines on the main series for the chart symbol's open trades (entry, stop-loss,
 * take-profit) and pending orders, labelled on the price scale. Lines are kept by key and updated in
 * place; a re-created series takes its lines with it and they are drawn again.
 */
export function useTradeLines(
  series: ISeriesApi<SeriesType> | null,
  instrumentId: string,
  positions: Trade[],
  orders: Order[],
  palette: ChartPalette,
  enabled: boolean,
) {
  const state = useRef<{ series: ISeriesApi<SeriesType> | null; lines: Map<string, IPriceLine> }>({ series: null, lines: new Map() });

  useEffect(() => {
    if (state.current.series !== series) state.current = { series, lines: new Map() };
    const { lines } = state.current;
    if (!series) return;
    const specs = enabled ? tradeLineSpecs(instrumentId, positions, orders, palette) : [];
    const wanted = new Set(specs.map((s) => s.key));
    for (const [key, line] of lines) {
      if (!wanted.has(key)) {
        series.removePriceLine(line);
        lines.delete(key);
      }
    }
    for (const s of specs) {
      const options = { price: s.price, color: s.color, lineStyle: s.style, title: s.title, lineWidth: 1 as const, axisLabelVisible: true };
      const existing = lines.get(s.key);
      if (existing) existing.applyOptions(options);
      else lines.set(s.key, series.createPriceLine(options));
    }
  }, [series, instrumentId, positions, orders, palette, enabled]);
}
