/**
 * Chart canvas colours.
 *
 * The values live in src/app/globals.css (the `--color-chart-*` tokens, light in @theme and dark in
 * .dark). The chart library draws on a canvas and can't read CSS, so `chartPalette()` reads the
 * tokens from the stylesheet once per theme and hands them over as plain strings.
 *
 * To add a theme: add it to THEMES and give it a token block in globals.css (a `.<name>` class).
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
  /** Selected drawing handles and other chart-level highlights. */
  selection: string;
  /** Emphasised text drawn on the chart. */
  label: string;
  /** Live bid and ask price lines. */
  bid: string;
  ask: string;
  /** Backtesting trade lines: entry, stop-loss, take-profit, pending orders. */
  entry: string;
  stop: string;
  target: string;
  order: string;
  /** Optional per-part candle colours; each falls back to `up` / `down`. */
  wickUp?: string;
  wickDown?: string;
  borderUp?: string;
  borderDown?: string;
}

/** Palette key -> CSS token name (without the `--color-chart-` prefix). */
const TOKENS: Record<keyof Omit<ChartPalette, "wickUp" | "wickDown" | "borderUp" | "borderDown">, string> = {
  background: "background",
  text: "text",
  grid: "grid",
  border: "border",
  up: "up",
  down: "down",
  line: "line",
  areaTop: "area-top",
  areaBottom: "area-bottom",
  crosshair: "crosshair",
  selection: "selection",
  label: "label",
  bid: "bid",
  ask: "ask",
  entry: "entry",
  stop: "stop",
  target: "target",
  order: "order",
};

/**
 * Used only where there is no stylesheet: server rendering (the chart never draws there) and unit
 * tests. Neutral on purpose: if you see these colours in the app, a token is missing from globals.css.
 */
const NO_STYLESHEET: ChartPalette = {
  background: "#000000",
  text: "#808080",
  grid: "#202020",
  border: "#404040",
  up: "#00a000",
  down: "#a00000",
  line: "#808080",
  areaTop: "rgba(128,128,128,0.3)",
  areaBottom: "rgba(128,128,128,0.02)",
  crosshair: "#808080",
  selection: "#808080",
  label: "#c0c0c0",
  bid: "#a00000",
  ask: "#00a000",
  entry: "#808080",
  stop: "#a00000",
  target: "#00a000",
  order: "#808080",
};

const cache = new Map<Theme, ChartPalette>();

/** The chart colours for a theme, read from the CSS tokens. */
export function chartPalette(theme: Theme): ChartPalette {
  const hit = cache.get(theme);
  if (hit) return hit;
  if (typeof document === "undefined" || typeof getComputedStyle === "undefined") return NO_STYLESHEET;

  // Probe element with only this theme's class, so the page's current theme doesn't leak in.
  const probe = document.createElement("div");
  probe.className = theme === "light" ? "" : theme;
  probe.style.display = "none";
  document.body.appendChild(probe);
  const css = getComputedStyle(probe);
  const palette = { ...NO_STYLESHEET };
  let found = 0;
  for (const [key, token] of Object.entries(TOKENS) as [keyof typeof TOKENS, string][]) {
    const value = css.getPropertyValue(`--color-chart-${token}`).trim();
    if (value) {
      palette[key] = value;
      found++;
    }
  }
  probe.remove();

  if (found === 0) return NO_STYLESHEET; // stylesheet not loaded yet: don't cache, try again next time
  if (found < Object.keys(TOKENS).length) console.warn(`[theme] some --color-chart-* tokens are missing for "${theme}"`);
  cache.set(theme, palette);
  return palette;
}

/** Forget cached palettes (e.g. after the stylesheet changes in development). */
export const clearChartPaletteCache = () => cache.clear();
