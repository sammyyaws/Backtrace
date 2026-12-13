import { ColorType, type DeepPartial, type ChartOptions } from "lightweight-charts";
import type { Theme } from "@/store/slices/uiSlice";

export const CANDLE_COLORS = {
  up: "#26a69a",
  down: "#ef5350",
};

/** Default light and dark chart themes (SRS §3.6). */
export function chartThemeOptions(theme: Theme): DeepPartial<ChartOptions> {
  const dark = theme === "dark";
  const grid = dark ? "#1f2633" : "#eef0f3";
  const text = dark ? "#9aa4b2" : "#4b5563";
  const border = dark ? "#2a3140" : "#d9dde3";

  return {
    layout: {
      background: { type: ColorType.Solid, color: dark ? "#0f131a" : "#ffffff" },
      textColor: text,
      attributionLogo: true,
    },
    grid: {
      vertLines: { color: grid },
      horzLines: { color: grid },
    },
    rightPriceScale: { borderColor: border },
    timeScale: { borderColor: border, timeVisible: true, secondsVisible: true },
  };
}
