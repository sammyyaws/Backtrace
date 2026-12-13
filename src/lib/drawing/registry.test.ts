import { describe, expect, it } from "vitest";
import { CATEGORIES, completeAnchors, getTool, minAnchors, padDraft, TOOLS, toolsIn } from "./registry";
import { SeriesData } from "./mapper";
import { makeFormatter } from "./format";
import { DEFAULT_STYLE, sanitizeStyle } from "./style";
import { hitShapes, shapesAreFinite, shapesBounds } from "./shapes";
import type { Anchor, BuildContext, Mapper } from "./types";

/** 200 synthetic 1h candles on a gentle wave. */
const T0 = 1_700_000_000, STEP = 3600;
const candles = Array.from({ length: 200 }, (_, i) => {
  const base = 100 + Math.sin(i / 9) * 8 + i * 0.05;
  return { time: T0 + i * STEP, open: base, high: base + 2, low: base - 2, close: base + Math.cos(i / 5) };
});
const data = new SeriesData(candles);
const view = { x0: 0, y0: 0, x1: 1000, y1: 600 };
const map: Mapper = {
  x: (t) => (data.axis.toLogical(t) - 40) * 6,
  y: (p) => 600 - (p - 80) * 12,
  time: (x) => data.axis.toTime(x / 6 + 40),
  price: (y) => 80 + (600 - y) / 12,
  bars: (a, b) => data.axis.toLogical(b) - data.axis.toLogical(a),
};

/** Deterministic anchors that zig-zag so every tool gets non-degenerate geometry. */
function anchorsFor(n: number): Anchor[] {
  return Array.from({ length: n }, (_, i) => ({
    time: T0 + (60 + i * 12) * STEP,
    price: 100 + (i % 2 === 0 ? 1 : -1) * (4 + i) + i,
  }));
}

function ctxFor(toolId: string, anchors: Anchor[], draft = false): BuildContext {
  const tool = getTool(toolId)!;
  return {
    anchors,
    pts: anchors.map((a) => ({ x: map.x(a.time), y: map.y(a.price) })),
    style: sanitizeStyle(tool.defaultStyle, DEFAULT_STYLE),
    props: tool.defaultProps,
    view, map, data, fmt: makeFormatter(2), draft,
  };
}

describe("registry", () => {
  it("contains all 79 tools from the specification (4 pointer modes are not tools)", () => {
        expect(TOOLS).toHaveLength(79);
  });
  it("has unique ids and per-category counts from the spec", () => {
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
    const counts = Object.fromEntries(CATEGORIES.map((c) => [c.id, toolsIn(c.id).length]));
    expect(counts).toEqual({ lines: 10, channels: 9, shapes: 12, fibonacci: 11, gann: 5, patterns: 12, measure: 9, annotations: 11 });
  });
});

describe.each(TOOLS.map((t) => [t.id, t] as const))("tool %s", (id, tool) => {
  const need = tool.creation.kind === "freehand" ? 25 : minAnchors(tool);
  const count = tool.creation.kind === "multi" ? need + 2 : need;

  it("builds finite, non-empty shapes from complete anchors", () => {
    const anchors = completeAnchors(tool, anchorsFor(count));
    const shapes = tool.build(ctxFor(id, anchors));
    expect(shapes.length).toBeGreaterThan(0);
    expect(shapesAreFinite(shapes)).toBe(true);
    expect(shapesBounds(shapes)).not.toBeNull();
  });

  it("never throws or yields NaN for degenerate anchors (all equal)", () => {
    const same: Anchor = { time: T0 + 100 * STEP, price: 100 };
    const anchors = completeAnchors(tool, Array.from({ length: count }, () => ({ ...same })));
    const shapes = tool.build(ctxFor(id, anchors));
    expect(shapesAreFinite(shapes)).toBe(true);
  });

  it("works while a draft is being placed (fewer anchors)", () => {
    for (let k = 1; k < need; k++) {
      const placed = anchorsFor(k);
      const anchors = completeAnchors(tool, padDraft(tool, placed, { time: T0 + 150 * STEP, price: 97 }));
      const shapes = tool.build(ctxFor(id, anchors, true));
      expect(shapesAreFinite(shapes)).toBe(true);
    }
  });

  it("works with anchors far outside the loaded data (future and past)", () => {
    const far = anchorsFor(count).map((a, i) => ({ time: a.time + (i % 2 ? 400 : -400) * STEP, price: a.price }));
    expect(shapesAreFinite(tool.build(ctxFor(id, completeAnchors(tool, far))))).toBe(true);
  });

  it("can be selected by clicking one of its own shapes", () => {
    const shapes = tool.build(ctxFor(id, completeAnchors(tool, anchorsFor(count))));
    const solid = shapes.find((s) => s.type === "poly" && s.hit !== "none" && s.pts.length >= 2);
    const text = shapes.find((s) => s.type === "text" && s.hit !== false);
    if (solid && solid.type === "poly") {
      // Stroke hits are probed on a vertex; fill-only shapes on their centroid.
      const probe = solid.hit === "fill"
        ? { x: solid.pts.reduce((a, p) => a + p.x, 0) / solid.pts.length, y: solid.pts.reduce((a, p) => a + p.y, 0) / solid.pts.length }
        : solid.pts[0];
      expect(hitShapes(shapes, probe, 8)).toBe(true);
    } else {
      expect(text).toBeDefined();
    }
  });

  it("props validation is idempotent and falls back for garbage", () => {
    const clean = tool.sanitizeProps(tool.defaultProps);
    expect(tool.sanitizeProps(clean)).toEqual(clean);
    expect(tool.sanitizeProps("junk")).toEqual(tool.sanitizeProps(undefined));
    expect(() => tool.sanitizeProps({ levels: 5, text: 3, direction: {} })).not.toThrow();
  });
});

describe("position tools", () => {
  it("add a mirrored stop level on completion and keep it at the target's time", () => {
    const tool = getTool("long-position")!;
    const [entry, target] = anchorsFor(2);
    const done = completeAnchors(tool, [entry, target]);
    expect(done).toHaveLength(3);
    expect(done[2].time).toBe(target.time);
    expect(done[2].price).toBeCloseTo(entry.price - (target.price - entry.price));
    const moved = tool.normalize!([done[0], done[1], { time: done[1].time + 9999, price: done[2].price }], 2);
    expect(moved[2].time).toBe(done[1].time);
  });
});

describe("magnet", () => {
  it("snaps to the candle time and the nearest OHLC value within the radius only", async () => {
    const { snapToCandle } = await import("./magnet");
    const i = 50;
    const near = snapToCandle(data, data.axis, i + 0.3, data.high[i] + 0.05, map.y, 28);
    expect(near.time).toBe(data.times[i]);
    expect(near.price).toBe(data.high[i]);
    const far = snapToCandle(data, data.axis, i, data.high[i] + 30, map.y, 28);
    expect(far.price).toBeCloseTo(data.high[i] + 30);
    const outside = snapToCandle(data, data.axis, 999, 100, map.y, 28);
    expect(outside.price).toBe(100);
  });
});
