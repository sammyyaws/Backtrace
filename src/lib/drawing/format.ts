import type { Formatter } from "./types";

/** Short human duration: 90 -> "1m 30s", 93_600 -> "1d 2h". */
export function formatDuration(seconds: number): string {
  let s = Math.abs(Math.round(seconds));
  if (s === 0) return "0s";
  const parts: string[] = [];
  for (const [unit, size] of [["d", 86_400], ["h", 3600], ["m", 60], ["s", 1]] as const) {
    if (s >= size) {
      parts.push(`${Math.floor(s / size)}${unit}`);
      s %= size;
    }
    if (parts.length === 2) break;
  }
  return parts.join(" ");
}

/** "2026-12-13 15:30" in UTC (the chart's internal time standard, SRS §6.2). */
export function formatTimestamp(t: number): string {
  if (!Number.isFinite(t)) return "";
  return new Date(t * 1000).toISOString().replace("T", " ").slice(0, 16);
}

export function formatPercentValue(v: number): string {
  if (!Number.isFinite(v)) return "0.00%";
  const fixed = Math.abs(v).toFixed(2);
  return Number(fixed) === 0 ? "0.00%" : `${v > 0 ? "+" : "-"}${fixed}%`;
}

/** Formatter used by tools. `pricePrecision` comes from the instrument. */
export function makeFormatter(pricePrecision: number): Formatter {
  const p = Math.max(0, Math.min(10, pricePrecision));
  return {
    price: (v) => (Number.isFinite(v) ? v.toLocaleString("en-US", { minimumFractionDigits: p, maximumFractionDigits: p }) : ""),
    percent: formatPercentValue,
    time: formatTimestamp,
    duration: formatDuration,
  };
}
