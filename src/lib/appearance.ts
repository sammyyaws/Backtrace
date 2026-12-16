import { chartPalette, THEMES, type ChartPalette, type Theme } from "@/config/theme";

/**
 * Chart customisation (SRS §3.6): the user's overrides on top of a theme's palette.
 * Pure TypeScript (no React, no chart library) so it is easy to test and to sync later.
 *
 * To make another colour customisable: add it to COLOR_FIELDS below (and to ChartPalette
 * if it is new). The settings dialog renders COLOR_FIELDS, so nothing else changes.
 */

export type ColorKey = "background" | "up" | "down" | "borderUp" | "borderDown" | "wickUp" | "wickDown" | "grid" | "crosshair";

export const COLOR_FIELDS: { key: ColorKey; label: string; group: "candles" | "canvas" }[] = [
  { key: "up", label: "Bullish candle", group: "candles" },
  { key: "down", label: "Bearish candle", group: "candles" },
  { key: "wickUp", label: "Bullish wick", group: "candles" },
  { key: "wickDown", label: "Bearish wick", group: "candles" },
  { key: "borderUp", label: "Bullish border", group: "candles" },
  { key: "borderDown", label: "Bearish border", group: "candles" },
  { key: "background", label: "Background", group: "canvas" },
  { key: "grid", label: "Grid lines", group: "canvas" },
  { key: "crosshair", label: "Crosshair", group: "canvas" },
];

export const CROSSHAIR_STYLES = ["dashed", "solid", "dotted"] as const;
export type CrosshairStyle = (typeof CROSSHAIR_STYLES)[number];

export const BAR_SPACING_RANGE = { min: 3, max: 30 } as const;

export type ColorOverrides = Partial<Record<ColorKey, string>>;

export interface AppearanceState {
  /** Overrides are kept per theme so a custom dark background doesn't leak into the light theme. */
  colors: Partial<Record<Theme, ColorOverrides>>;
  /** Draw candle borders (colours default to the candle colour). */
  bordersVisible: boolean;
  gridVisible: boolean;
  crosshairStyle: CrosshairStyle;
  priceScaleVisible: boolean;
  timeScaleVisible: boolean;
  /** Pixels between candles. */
  barSpacing: number;
  /** Bid and ask lines on the chart (for instruments whose feed streams them). */
  bidAskVisible: boolean;
}

export const DEFAULT_APPEARANCE: AppearanceState = {
  colors: {},
  bordersVisible: false,
  gridVisible: true,
  crosshairStyle: "dashed",
  priceScaleVisible: true,
  timeScaleVisible: true,
  barSpacing: 8,
  bidAskVisible: true,
};

const HEX = /^#[0-9a-f]{6}$/i;
export const isHexColor = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

/** The palette the chart actually uses: theme defaults + the user's overrides. */
export function resolvePalette(theme: Theme, appearance: AppearanceState): ChartPalette {
  const base = chartPalette(theme);
  const o = appearance.colors[theme] ?? {};
  const palette: ChartPalette = {
    ...base,
    background: o.background ?? base.background,
    grid: o.grid ?? base.grid,
    crosshair: o.crosshair ?? base.crosshair,
    up: o.up ?? base.up,
    down: o.down ?? base.down,
    wickUp: o.wickUp,
    wickDown: o.wickDown,
  };
  if (appearance.bordersVisible) {
    palette.borderUp = o.borderUp ?? palette.up;
    palette.borderDown = o.borderDown ?? palette.down;
  }
  return palette;
}

/**
 * Turn anything read from storage into a valid AppearanceState: unknown or
 * malformed fields fall back to defaults, so old or corrupted data never breaks the chart.
 */
export function sanitizeAppearance(raw: unknown): AppearanceState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const colors: AppearanceState["colors"] = {};
  const rawColors = (r.colors && typeof r.colors === "object" ? r.colors : {}) as Record<string, unknown>;
  for (const theme of THEMES) {
    const src = rawColors[theme];
    if (!src || typeof src !== "object") continue;
    const clean: ColorOverrides = {};
    for (const { key } of COLOR_FIELDS) {
      const v = (src as Record<string, unknown>)[key];
      if (isHexColor(v)) clean[key] = v;
    }
    colors[theme] = clean;
  }
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const spacing = typeof r.barSpacing === "number" && Number.isFinite(r.barSpacing) ? r.barSpacing : DEFAULT_APPEARANCE.barSpacing;
  return {
    colors,
    bordersVisible: bool(r.bordersVisible, DEFAULT_APPEARANCE.bordersVisible),
    gridVisible: bool(r.gridVisible, DEFAULT_APPEARANCE.gridVisible),
    crosshairStyle: (CROSSHAIR_STYLES as readonly unknown[]).includes(r.crosshairStyle)
      ? (r.crosshairStyle as CrosshairStyle)
      : DEFAULT_APPEARANCE.crosshairStyle,
    priceScaleVisible: bool(r.priceScaleVisible, DEFAULT_APPEARANCE.priceScaleVisible),
    timeScaleVisible: bool(r.timeScaleVisible, DEFAULT_APPEARANCE.timeScaleVisible),
    barSpacing: Math.min(BAR_SPACING_RANGE.max, Math.max(BAR_SPACING_RANGE.min, spacing)),
    bidAskVisible: bool(r.bidAskVisible, DEFAULT_APPEARANCE.bidAskVisible),
  };
}
