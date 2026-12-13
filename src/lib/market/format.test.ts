import { describe, expect, it } from "vitest";
import { changeClass, formatPercent, formatPrice, formatVolume } from "./format";

describe("format", () => {
  it("formats prices to the instrument precision with separators", () => {
    expect(formatPrice(97123.456, 2)).toBe("97,123.46");
    expect(formatPrice(1.0834, 5)).toBe("1.08340");
  });

  it("formats signed percentages", () => {
    expect(formatPercent(1.254)).toBe("+1.25%");
    expect(formatPercent(-0.4)).toBe("-0.40%");
    expect(formatPercent(0)).toBe("0.00%");
    expect(formatPercent(-0.001)).toBe("0.00%");
  });

  it("formats volumes compactly", () => {
    expect(formatVolume(950)).toBe("950.00");
    expect(formatVolume(12_340)).toBe("12.34K");
    expect(formatVolume(5_600_000)).toBe("5.60M");
    expect(formatVolume(7_100_000_000)).toBe("7.10B");
  });

  it("picks a colour class by sign", () => {
    expect(changeClass(1)).toBe("text-up");
    expect(changeClass(-1)).toBe("text-down");
    expect(changeClass(0)).toBe("text-muted");
  });
});
