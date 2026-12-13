import { bar } from "./bar";
import { candlestick } from "./candlestick";
import { heikinAshi } from "./heikinAshi";
import { line } from "./line";
import type { ChartTypeDefinition } from "./types";

/**
 * Chart type registry. Order here = order in the toolbar.
 * To add a type (e.g. Renko, area, baseline): create its file and add it below.
 */
export const CHART_TYPES = [candlestick, bar, line, heikinAshi] as const;

export type ChartTypeId = (typeof CHART_TYPES)[number]["id"];

export const DEFAULT_CHART_TYPE: ChartTypeId = "candlestick";

const byId = new Map<string, ChartTypeDefinition>(CHART_TYPES.map((t) => [t.id, t]));

export function getChartType(id: string): ChartTypeDefinition {
  return byId.get(id) ?? candlestick;
}

export function isChartTypeId(id: string): id is ChartTypeId {
  return byId.has(id);
}

export type { ChartTypeDefinition, MountedSeries, ChartTypeContext } from "./types";
