import type { ValueFormat } from "../core/types";

/**
 * Indicator Engine — value formatting for the legend and price scales. Presentation only: it never
 * changes a value, just how it is written.
 */

/** Decimal places that keep a value readable: big numbers get 2, tiny ones more. */
export function autoPrecision(v: number): number {
  const a = Math.abs(v);
  if (a === 0 || !Number.isFinite(a)) return 2;
  if (a >= 1) return 2;
  if (a >= 0.01) return 4;
  return Math.min(8, Math.ceil(-Math.log10(a)) + 2);
}

const COMPACT = [
  { v: 1e12, s: "T" },
  { v: 1e9, s: "B" },
  { v: 1e6, s: "M" },
  { v: 1e3, s: "K" },
];

/**
 * Format one value. `pricePrecision` is the instrument's decimals (used for price-unit outputs);
 * `precision` is the user's override from the style tab (null = automatic).
 */
export function formatIndicatorValue(v: number, format: ValueFormat = "number", precision: number | null = null, pricePrecision = 2): string {
  if (!Number.isFinite(v)) return "—";
  if (format === "volume" && precision === null) {
    const a = Math.abs(v);
    for (const c of COMPACT) if (a >= c.v) return `${(v / c.v).toFixed(2)}${c.s}`;
    return v.toFixed(a >= 100 ? 0 : 2);
  }
  const digits = precision ?? (format === "price" ? pricePrecision : autoPrecision(v));
  return format === "percent" ? `${v.toFixed(digits)}%` : v.toFixed(digits);
}
