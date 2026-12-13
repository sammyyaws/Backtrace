import { ColorType, type ChartOptions, type DeepPartial } from "lightweight-charts";
import type { ChartPalette } from "@/config/theme";

/** Chart-level options derived from the active palette (SRS §3.6). */
export function chartOptions(p: ChartPalette): DeepPartial<ChartOptions> {
  return {
    layout: {
      background: { type: ColorType.Solid, color: p.background },
      textColor: p.text,
      attributionLogo: true,
    },
    grid: { vertLines: { color: p.grid }, horzLines: { color: p.grid } },
    rightPriceScale: { borderColor: p.border },
    timeScale: { borderColor: p.border, timeVisible: true, secondsVisible: true },
  };
}
