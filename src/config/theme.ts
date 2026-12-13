/**
 * Single source of truth for colours used inside the chart canvas.
 * UI colours (panels, borders, accent) are CSS tokens in src/app/globals.css.
 * To add a theme: add an entry here and a matching block in globals.css.
 */

export const THEMES = ["dark", "light"] as const;
export type Theme = (typeof THEMES)[number];

export interface ChartPalette {
  background: string;
  text: string;
  grid: string;
  border: string;
  up: string;
  down: string;
  line: string;
  areaTop: string;
  areaBottom: string;
  crosshair: string;
  /** Optional per-part candle colours; each falls back to `up` / `down`. */
  wickUp?: string;
  wickDown?: string;
  borderUp?: string;
  borderDown?: string;
}

export const CHART_PALETTES: Record<Theme, ChartPalette> = {
  dark: {
    background: "#0f131a",
    text: "#9aa4b2",
    grid: "#1f2633",
    border: "#2a3140",
    up: "#26a69a",
    down: "#ef5350",
    line: "#3b82f6",
    areaTop: "rgba(59,130,246,0.35)",
    areaBottom: "rgba(59,130,246,0.02)",
    crosshair: "#758696",
  },
  light: {
    background: "#ffffff",
    text: "#4b5563",
    grid: "#eef0f3",
    border: "#d9dde3",
    up: "#26a69a",
    down: "#ef5350",
    line: "#2563eb",
    areaTop: "rgba(37,99,235,0.3)",
    areaBottom: "rgba(37,99,235,0.02)",
    crosshair: "#9598a1",
  },
};
