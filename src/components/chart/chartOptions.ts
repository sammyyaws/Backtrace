import { ColorType, LineStyle, type ChartOptions, type DeepPartial } from "lightweight-charts";
import type { ChartPalette } from "@/config/theme";
import type { AppearanceState, CrosshairStyle } from "@/lib/appearance";

const LINE_STYLES: Record<CrosshairStyle, LineStyle> = {
  solid: LineStyle.Solid,
  dashed: LineStyle.Dashed,
  dotted: LineStyle.Dotted,
};

/** Chart-level options from the resolved palette and the user's appearance settings (SRS §3.6). */
export function chartOptions(p: ChartPalette, a: AppearanceState): DeepPartial<ChartOptions> {
  const crosshairLine = { color: p.crosshair, style: LINE_STYLES[a.crosshairStyle], labelBackgroundColor: p.crosshair };
  return {
    layout: {
      background: { type: ColorType.Solid, color: p.background },
      textColor: p.text,
      // Our own mark is drawn instead (ChartCanvas); the licence credit is shown elsewhere, see config/attribution.ts.
      attributionLogo: false,
    },
    grid: {
      vertLines: { color: p.grid, visible: a.gridVisible },
      horzLines: { color: p.grid, visible: a.gridVisible },
    },
    crosshair: { vertLine: crosshairLine, horzLine: crosshairLine },
    rightPriceScale: { borderColor: p.border, visible: a.priceScaleVisible },
    timeScale: {
      borderColor: p.border,
      visible: a.timeScaleVisible,
      timeVisible: true,
      secondsVisible: true,
      barSpacing: a.barSpacing,
    },
  };
}
