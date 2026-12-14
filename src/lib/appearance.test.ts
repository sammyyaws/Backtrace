import { describe, expect, it } from "vitest";
import { chartPalette } from "@/config/theme";
import { BAR_SPACING_RANGE, DEFAULT_APPEARANCE, resolvePalette, sanitizeAppearance } from "./appearance";

describe("resolvePalette", () => {
  it("returns the theme defaults when nothing is customised", () => {
    const p = resolvePalette("dark", DEFAULT_APPEARANCE);
    expect(p.background).toBe(chartPalette("dark").background);
    expect(p.up).toBe(chartPalette("dark").up);
    expect(p.borderUp).toBeUndefined();
  });

  it("applies overrides only to the theme they were made in", () => {
    const a = { ...DEFAULT_APPEARANCE, colors: { dark: { background: "#000000", up: "#00ff00" } } };
    expect(resolvePalette("dark", a).background).toBe("#000000");
    expect(resolvePalette("dark", a).up).toBe("#00ff00");
    expect(resolvePalette("light", a).background).toBe(chartPalette("light").background);
  });

  it("only sets border colours when borders are visible, defaulting them to the candle colour", () => {
    const a = { ...DEFAULT_APPEARANCE, bordersVisible: true, colors: { dark: { up: "#112233" } } };
    const p = resolvePalette("dark", a);
    expect(p.borderUp).toBe("#112233");
    expect(p.borderDown).toBe(chartPalette("dark").down);
  });
});

describe("sanitizeAppearance", () => {
  it("falls back to defaults for missing or non-object input", () => {
    expect(sanitizeAppearance(undefined)).toEqual(DEFAULT_APPEARANCE);
    expect(sanitizeAppearance("nope")).toEqual(DEFAULT_APPEARANCE);
  });

  it("drops invalid colours, unknown themes and bad option values", () => {
    const result = sanitizeAppearance({
      colors: { dark: { up: "#abcdef", down: "red", bogus: "#000000" }, neon: { up: "#000000" } },
      crosshairStyle: "wavy",
      gridVisible: "yes",
      barSpacing: 9999,
    });
    expect(result.colors).toEqual({ dark: { up: "#abcdef" } });
    expect(result.crosshairStyle).toBe(DEFAULT_APPEARANCE.crosshairStyle);
    expect(result.gridVisible).toBe(true);
    expect(result.barSpacing).toBe(BAR_SPACING_RANGE.max);
  });

  it("keeps valid saved values", () => {
    const saved = { ...DEFAULT_APPEARANCE, gridVisible: false, crosshairStyle: "dotted" as const, barSpacing: 12 };
    expect(sanitizeAppearance(saved)).toEqual(saved);
  });
});
