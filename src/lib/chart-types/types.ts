import type { IChartApi, ISeriesApi, PriceFormat, SeriesType } from "lightweight-charts";
import type { IconType } from "react-icons";
import type { ChartPalette } from "@/config/theme";
import type { Candle } from "@/lib/market/types";

export interface ChartTypeContext {
  palette: ChartPalette;
  priceFormat: PriceFormat;
}

/** What the chart canvas holds while a chart type is active. */
export interface MountedSeries {
  series: ISeriesApi<SeriesType>;
  /** Replace the data (raw candles in, the type transforms them). */
  setCandles(candles: readonly Candle[]): void;
  /**
   * Live update: only the last candle changed or one was appended. Redraws just the last point, which
   * keeps the user's zoom and scroll and lets the chart follow new bars. `candles` is the full list.
   */
  updateLast(candles: readonly Candle[]): void;
}

/**
 * Everything about one chart type, in one place.
 * To add a chart type: create a file in this folder exporting a definition,
 * then add it to CHART_TYPES in ./index.ts. Nothing else needs to change.
 */
export interface ChartTypeDefinition<Id extends string = string> {
  id: Id;
  label: string;
  icon: IconType;
  /** Shown in the toolbar; set false to hide experimental types. */
  enabled?: boolean;
  mount(chart: IChartApi, ctx: ChartTypeContext): MountedSeries;
}

/** Helper that keeps the literal id type so ChartTypeId stays a precise union. */
export function defineChartType<const Id extends string>(def: ChartTypeDefinition<Id>): ChartTypeDefinition<Id> {
  return def;
}
