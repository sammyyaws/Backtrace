import { MA_TYPES, type IndicatorDefinition, type IntParam, type MaType, type NumberParam, type Params, type SelectParam, type Source, type SourceParam } from "../core/types";

/**
 * Shared pieces for indicator definitions: parameter builders, colours and small typed getters.
 * Keeping these in one place makes every indicator's settings look and behave the same.
 */

/** Identity helper that keeps the state type `S` checked inside init/next. */
export const defineIndicator = <S>(def: IndicatorDefinition<S>): IndicatorDefinition<S> => def;

/* Parameter builders --------------------------------------------------------------------------- */

export const length = (def: number, label = "Length", key = "length", max = 2000): IntParam => ({ key, label, type: "int", default: def, min: 1, max });
export const source = (def: Source = "close"): SourceParam => ({ key: "source", label: "Source", type: "source", default: def });
export const offset = (): IntParam => ({ key: "offset", label: "Offset", type: "int", default: 0, min: -500, max: 500, inLabel: false, help: "Shift the plot left (-) or right (+) by this many bars." });
export const mult = (def: number, label = "Multiplier", key = "mult"): NumberParam => ({ key, label, type: "number", default: def, min: 0.001, max: 50, step: 0.1 });
export const level = (key: string, label: string, def: number, min = -1e9, max = 1e9): NumberParam => ({ key, label, type: "number", default: def, min, max, inLabel: false });

const MA_LABELS: Record<MaType, string> = { sma: "SMA", ema: "EMA", wma: "WMA", rma: "SMMA (RMA)", vwma: "VWMA", dema: "DEMA", tema: "TEMA", hma: "HMA" };
export const maType = (def: MaType = "sma", key = "maType", label = "MA type", types: readonly MaType[] = MA_TYPES): SelectParam => ({
  key,
  label,
  type: "select",
  default: def,
  options: types.map((t) => ({ value: t, label: MA_LABELS[t] })),
  inLabel: false,
});

/* Typed getters (params are validated before they reach an indicator) ------------------------- */

export const int = (p: Params, k: string): number => Math.max(1, Math.round(Number(p[k])));
export const numP = (p: Params, k: string): number => Number(p[k]);
export const src = (p: Params, k = "source"): Source => p[k] as Source;
export const ma = (p: Params, k = "maType"): MaType => p[k] as MaType;
export const offsetOf = (p: Params): number => Math.round(Number(p.offset ?? 0)) || 0;

/* Colours (TradingView-like defaults so traders recognise them) ------------------------------- */

export const C = {
  blue: "#2962ff",
  orange: "#ff6d00",
  red: "#f23645",
  green: "#089981",
  teal: "#26a69a",
  purple: "#7e57c2",
  yellow: "#ffeb3b",
  amber: "#ff9800",
  pink: "#e91e63",
  grey: "#787b86",
  lightGreen: "#b2dfdb",
  lightRed: "#ffcdd2",
  sky: "#2196f3",
} as const;
