import { getInstrument } from "@/lib/market/instruments";

export function money(n: number | null | undefined, signed = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n < 0) return `-$${s}`;
  return `${signed && n > 0 ? "+" : ""}$${s}`;
}

export function price(n: number | null | undefined, instrumentId: string): string {
  if (n === null || n === undefined) return "–";
  const precision = getInstrument(instrumentId)?.pricePrecision ?? 5;
  return n.toFixed(precision);
}

export function symbolOf(instrumentId: string): string {
  return getInstrument(instrumentId)?.symbol ?? instrumentId.split(":")[1] ?? instrumentId;
}

export function utc(t: number | null | undefined): string {
  if (t === null || t === undefined) return "–";
  return new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "–";
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Tailwind text class for a P/L value. */
export function pnlClass(n: number | null | undefined): string {
  if (!n) return "text-fg-soft";
  return n > 0 ? "text-up" : "text-down";
}

/** "" -> null, otherwise the number (NaN for junk, which callers treat as invalid). */
export function parseLevel(text: string): number | null {
  const t = text.trim();
  return t === "" ? null : Number(t);
}
