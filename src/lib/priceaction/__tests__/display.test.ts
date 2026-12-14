import { describe, expect, it } from "vitest";
import { sanitizeSnapshot } from "@/store/persistence/snapshot";
import { DEFAULT_SETTINGS, isShown, sanitizeSettings, type PAObject } from "../index";

/** Price Action SRS §18.5: visibility settings, saved with the workspace. */

const obj = (p: Partial<PAObject>): PAObject => ({
  id: "x", kind: "fvg", type: "Bullish FVG", direction: "bullish", symbol: "S", timeframe: "1h", createdIndex: 0, createdTime: 0, confirmedIndex: 2, confirmedTime: 2,
  price: 1, sources: [], status: "active", history: [], meta: {}, ...p,
});

describe("display settings", () => {
  it("repairs damaged settings and fills new fields for older workspaces", () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings({ enabled: true, layers: { fvg: false, nonsense: true }, scope: "sideways", maxLive: 7 })).toEqual({
      ...DEFAULT_SETTINGS, enabled: true, layers: { ...DEFAULT_SETTINGS.layers, fvg: false },
    });
    expect(sanitizeSnapshot({ chart: {} }).priceAction).toEqual(DEFAULT_SETTINGS);
  });

  it("hides finished objects unless history is on, and filters by structure scope", () => {
    const on = { ...DEFAULT_SETTINGS, enabled: true, scope: "both" as const };
    expect(isShown(obj({ status: "active" }), on)).toBe(true);
    expect(isShown(obj({ status: "mitigated" }), on)).toBe(false);
    expect(isShown(obj({ status: "mitigated" }), { ...on, showHistory: true })).toBe(true);
    const internalBos = obj({ kind: "bos", meta: { scope: "internal" } });
    expect(isShown(internalBos, on)).toBe(true);
    expect(isShown(internalBos, { ...on, scope: "external" })).toBe(false);
    expect(isShown(obj({}), { ...on, layers: { ...on.layers, fvg: false } })).toBe(false);
  });
});
