/**
 * Indicator Engine — public entry point. See docs/INDICATOR_ENGINE.md for the architecture.
 *
 * Importing this module registers all built-in indicators. UI and chart code should import from
 * here rather than from individual files, so registration has always happened first.
 */
import "./calculations";

export * from "./core/types";
export { getIndicator, listIndicators, indicatorsIn, searchIndicators, registerIndicator, CATEGORIES } from "./core/registry";
export { IndicatorCalculator, CHECKPOINT_EVERY, type CalcError } from "./core/calculator";
export { toMarketSeries, alignCloses, typicalInterval, EMPTY_SERIES, type CandleLike } from "./core/data";
export { createLogger, isDebugEnabled, refreshDebugFlags } from "./core/debug";
export { defaultParams, validateParams, sanitizeParams, indicatorLabel, checkParam } from "./configuration/params";
export * from "./configuration/styles";
export * from "./configuration/instances";
export { BUILT_IN_INDICATORS } from "./calculations";
export { formatIndicatorValue, autoPrecision } from "./configuration/format";
