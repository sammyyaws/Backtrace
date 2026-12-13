/** Number formatting for prices and market summaries. Pure, so it is easy to test. */

export function formatPrice(value: number, precision: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: precision, maximumFractionDigits: precision });
}

/** "+1.25%", "-0.40%", "0.00%". */
export function formatPercent(value: number): string {
  const fixed = Math.abs(value).toFixed(2);
  if (Number(fixed) === 0) return "0.00%";
  return `${value > 0 ? "+" : "-"}${fixed}%`;
}

/** Compact volume: 1.2K, 3.4M, 5.6B. */
export function formatVolume(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(2)}K`;
  return value.toFixed(2);
}

/** Tailwind colour class for a signed change. */
export function changeClass(value: number): string {
  if (value > 0) return "text-up";
  if (value < 0) return "text-down";
  return "text-muted";
}
