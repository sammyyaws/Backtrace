import { registerIndicator } from "../core/registry";
import type { IndicatorDefinition } from "../core/types";
import { MOMENTUM } from "./momentum";
import { PIVOTS } from "./pivots";
import { STATISTICAL } from "./statistical";
import { TREND } from "./trend";
import { VOLATILITY } from "./volatility";
import { VOLUME } from "./volume";

/**
 * Every built-in indicator, registered once when this module is first imported.
 * To add an indicator: define it in the matching category file and add it to that file's list.
 * Nothing else changes (SRS §11: no core changes needed).
 */
export const BUILT_IN_INDICATORS: readonly IndicatorDefinition[] = [...TREND, ...MOMENTUM, ...VOLATILITY, ...VOLUME, ...PIVOTS, ...STATISTICAL];

for (const def of BUILT_IN_INDICATORS) registerIndicator(def);
