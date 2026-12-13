import { describe, expect, it } from "vitest";
import { TimeAxis } from "./mapper";
import { distToSegment, lineIntersection, lineSpan, pointInPolygon, regression, circleFrom3 } from "./geometry";
import { hexToRgb, rgbToHex, hexToHsl, hslToHex, parseColorText, pushRecent, isHex } from "./colors";
import { formatDuration } from "./format";

describe("TimeAxis", () => {
  const times = Array.from({ length: 10 }, (_, i) => 1000 + i * 60);
  const axis = new TimeAxis(times);
  it("maps candle times to their index", () => {
    expect(axis.toLogical(1000)).toBeCloseTo(0);
    expect(axis.toLogical(1000 + 5 * 60)).toBeCloseTo(5);
  });
  it("interpolates between candles", () => expect(axis.toLogical(1030)).toBeCloseTo(0.5));
  it("extrapolates into the future and past", () => {
    expect(axis.toLogical(1000 + 20 * 60)).toBeCloseTo(20);
    expect(axis.toLogical(1000 - 3 * 60)).toBeCloseTo(-3);
  });
  it("round-trips outside the data", () => {
    for (const t of [100, 1000 + 15 * 60 + 7, 1e9]) expect(axis.toTime(axis.toLogical(t))).toBeCloseTo(t, 3);
  });
  it("survives empty data", () => expect(Number.isFinite(new TimeAxis([]).toLogical(5))).toBe(true));
});

describe("geometry", () => {
  it("distToSegment clamps to the ends", () => {
    expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distToSegment({ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });
  it("lineIntersection finds crossings and rejects parallels", () => {
    expect(lineIntersection({ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 })).toEqual({ x: 1, y: 1 });
    expect(lineIntersection({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })).toBeNull();
  });
  it("pointInPolygon", () => {
    const sq = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    expect(pointInPolygon({ x: 2, y: 2 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 5, y: 2 }, sq)).toBe(false);
  });
  it("lineSpan extends to the view edges", () => {
    const [a, b] = lineSpan({ x: 10, y: 10 }, { x: 20, y: 10 }, true, true, { x0: 0, y0: 0, x1: 100, y1: 50 });
    // clipped just outside the view (4px padding) so the end caps never show
    expect(a.x).toBeCloseTo(-4); expect(b.x).toBeCloseTo(104);
  });
  it("regression recovers slope", () => expect(regression([1, 3, 5, 7]).slope).toBeCloseTo(2));
  it("circleFrom3 returns null for collinear points", () => {
    expect(circleFrom3({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 })).toBeNull();
    expect(circleFrom3({ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 })!.r).toBeCloseTo(1);
  });
});

describe("colors", () => {
  it("hex <-> rgb <-> hsl round-trips", () => {
    expect(rgbToHex(hexToRgb("#2962ff"))).toBe("#2962ff");
    expect(hslToHex(hexToHsl("#2962ff"))).toBe("#2962ff");
  });
  it("parses typed colour text", () => {
    expect(parseColorText("#FF0000")?.hex).toBe("#ff0000");
    expect(parseColorText("nonsense")).toBeNull();
  });
  it("isHex only accepts 6-digit hex", () => { expect(isHex("#ffffff")).toBe(true); expect(isHex("#fff")).toBe(false); });
  it("pushRecent dedupes and caps", () => {
    expect(pushRecent(["#111111", "#222222"], "#111111")).toEqual(["#111111", "#222222"]);
    expect(pushRecent(["#111111", "#222222"], "#333333", 2)).toEqual(["#333333", "#111111"]);
  });
});

describe("format", () => {
  it("formatDuration is readable", () => {
    expect(formatDuration(0)).toBeTruthy();
    expect(formatDuration(3600 * 25)).toMatch(/1d/);
  });
});
