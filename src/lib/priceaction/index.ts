/**
 * Price Action Engine — public entry point. See docs/PRICE_ACTION_ENGINE.md.
 */
export * from "./types";
export { DEFAULT_CONFIG, calendarFor, type PriceActionConfig, type SessionDef, type MarketCalendar } from "./config";
export { normalise, firstDifference, candleProblem, type RawCandle, type NormalisedData } from "./data";
export { query, counts, emptyStore, type Query, type StoreData } from "./store";
export { PriceActionEngine, DETECTORS, type UpdateInfo, type CorrectionTrace, type DetectorError, type EngineOptions } from "./engine";
export { levelStrength } from "./detectors/supportResistance";
export { structureBias } from "./detectors/structure";
export { findPatterns, PATTERN_NAMES } from "./detectors/patterns";
export { periodOf, sessionOccurrence, tzOffset } from "./calendar";
export * from "./display";
