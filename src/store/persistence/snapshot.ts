import { isChartTypeId, DEFAULT_CHART_TYPE } from "@/lib/chart-types";
import { sanitizeAppearance, DEFAULT_APPEARANCE } from "@/lib/appearance";
import { EMPTY_DRAWINGS, sanitizeDrawings } from "@/lib/drawing/sanitize";
import { EMPTY_INDICATORS, sanitizeIndicators } from "@/lib/indicators";
import { DEFAULT_SETTINGS as PA_DEFAULTS, sanitizeSettings as sanitizePriceAction } from "@/lib/priceaction/display";
import { getInstrument } from "@/lib/market/instruments";
import { isTimeframe } from "@/lib/market/timeframes";
import { initialChartState, type ChartState } from "../slices/chartSlice";
import type { WorkspaceSnapshot } from "./types";

export function defaultSnapshot(activeWatchlistId: string | null): WorkspaceSnapshot {
  return { chart: initialChartState, appearance: DEFAULT_APPEARANCE, activeWatchlistId, drawings: EMPTY_DRAWINGS, indicators: EMPTY_INDICATORS, priceAction: PA_DEFAULTS };
}

function sanitizeChart(raw: unknown): ChartState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = initialChartState;
  return {
    instrumentId: typeof r.instrumentId === "string" && getInstrument(r.instrumentId) ? r.instrumentId : d.instrumentId,
    timeframe: typeof r.timeframe === "string" && isTimeframe(r.timeframe) ? r.timeframe : d.timeframe,
    chartType: typeof r.chartType === "string" && isChartTypeId(r.chartType) ? r.chartType : DEFAULT_CHART_TYPE,
    priceScaleMode: r.priceScaleMode === "log" ? "log" : "regular",
  };
}

/**
 * Validate a stored snapshot before it reaches Redux. Unknown instruments,
 * timeframes or chart types (e.g. removed in a later release) fall back to
 * defaults instead of crashing the chart.
 */
export function sanitizeSnapshot(raw: unknown): WorkspaceSnapshot {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    chart: sanitizeChart(r.chart),
    appearance: sanitizeAppearance(r.appearance),
    activeWatchlistId: typeof r.activeWatchlistId === "string" ? r.activeWatchlistId : null,
    drawings: sanitizeDrawings(r.drawings),
    indicators: sanitizeIndicators(r.indicators),
    priceAction: sanitizePriceAction(r.priceAction),
  };
}
