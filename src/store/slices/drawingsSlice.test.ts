import { describe, expect, it } from "vitest";
import { makeStore } from "../store";
import { workspaceApplied } from "../actions";
import { defaultSnapshot, sanitizeSnapshot } from "../persistence/snapshot";
import { DRAWING_LIMIT, sanitizeDrawings } from "@/lib/drawing/sanitize";
import { DEFAULT_STYLE } from "@/lib/drawing/style";
import type { Drawing } from "@/lib/drawing/types";
import reducer, {
  addDrawing, beginTransaction, copySelection, duplicateSelection, endTransaction, groupSelection, paste, redo, removeDrawings, reorder,
  setSelection, undo, updateDrawing,
} from "./drawingsSlice";
import { addCustomColor, colorUsed, moveCustomColor, sanitizePrefs } from "./drawingPrefsSlice";

const make = (id: string, extra: Partial<Drawing> = {}): Drawing => ({
  id, tool: "trendline", name: "Trend Line", instrumentId: "BTCUSDT",
  anchors: [{ time: 1, price: 1 }, { time: 2, price: 2 }], style: DEFAULT_STYLE, props: {},
  visible: true, locked: false, createdAt: 1, updatedAt: 1, ...extra,
});

describe("drawingsSlice", () => {
  it("adds, selects, undoes and redoes", () => {
    const store = makeStore();
    store.dispatch(addDrawing(make("a")));
    expect(store.getState().drawings.order).toEqual(["a"]);
    expect(store.getState().drawings.selectedIds).toEqual(["a"]);
    store.dispatch(undo());
    expect(store.getState().drawings.order).toEqual([]);
    store.dispatch(redo());
    expect(store.getState().drawings.order).toEqual(["a"]);
  });

  it("a drag transaction is one undo step, and an unchanged one records nothing", () => {
    const store = makeStore();
    store.dispatch(addDrawing(make("a")));
    store.dispatch(beginTransaction("Move"));
    for (let i = 0; i < 5; i++) store.dispatch(updateDrawing({ id: "a", patch: { anchors: [{ time: i, price: 1 }, { time: 2, price: 2 }] } }));
    store.dispatch(endTransaction());
    expect(store.getState().drawings.past).toHaveLength(2);
    store.dispatch(beginTransaction("Move"));
    store.dispatch(endTransaction());
    expect(store.getState().drawings.past).toHaveLength(2);
    store.dispatch(undo());
    expect(store.getState().drawings.byId.a.anchors[0].time).toBe(1);
  });

  it("coalesces continuous edits into one undo step", () => {
    const store = makeStore();
    store.dispatch(addDrawing(make("a")));
    for (const c of ["#111111", "#222222", "#333333"]) {
      store.dispatch(updateDrawing({ id: "a", patch: { style: { lineColor: c } }, coalesce: "color" }));
    }
    expect(store.getState().drawings.past).toHaveLength(2);
    store.dispatch(undo());
    expect(store.getState().drawings.byId.a.style.lineColor).toBe(DEFAULT_STYLE.lineColor);
  });

  it("does not delete locked drawings; deleting one in a group deletes the group", () => {
    const store = makeStore();
    store.dispatch(addDrawing(make("a", { locked: true })));
    store.dispatch(removeDrawings(["a"]));
    expect(store.getState().drawings.order).toEqual(["a"]);
    store.dispatch(addDrawing(make("b")));
    store.dispatch(addDrawing(make("c")));
    store.dispatch(setSelection(["b", "c"]));
    store.dispatch(groupSelection());
    store.dispatch(removeDrawings(["b"]));
    expect(store.getState().drawings.order).toEqual(["a"]);
  });

  it("copies and pastes with an offset and fresh ids", () => {
    const store = makeStore();
    store.dispatch(addDrawing(make("a")));
    store.dispatch(copySelection());
    store.dispatch(paste({ instrumentId: "ETHUSDT", dTime: 10, dPrice: 5 }));
    const { order, byId } = store.getState().drawings;
    expect(order).toHaveLength(2);
    const copy = byId[order[1]];
    expect(copy.id).not.toBe("a");
    expect(copy.instrumentId).toBe("ETHUSDT");
    expect(copy.anchors[0]).toEqual({ time: 11, price: 6 });
  });

  it("reorders to front and back", () => {
    const store = makeStore();
    for (const id of ["a", "b", "c"]) store.dispatch(addDrawing(make(id)));
    store.dispatch(reorder({ ids: ["a"], to: "front" }));
    expect(store.getState().drawings.order).toEqual(["b", "c", "a"]);
    store.dispatch(reorder({ ids: ["a"], to: "backward" }));
    expect(store.getState().drawings.order).toEqual(["b", "a", "c"]);
  });

  it("loading a workspace replaces drawings and clears history", () => {
    const store = makeStore();
    store.dispatch(addDrawing(make("a")));
    store.dispatch(workspaceApplied({ ...defaultSnapshot(null), drawings: { byId: { z: make("z") }, order: ["z"] } }));
    expect(store.getState().drawings.order).toEqual(["z"]);
    expect(store.getState().drawings.past).toHaveLength(0);
  });
});

describe("drawing persistence validation", () => {
  it("repairs bad drawings, drops unusable ones and keeps unknown tools", () => {
    const out = sanitizeDrawings({
      order: ["good", "bad", "future"],
      byId: {
        good: { ...make("good"), style: { lineColor: "red", lineWidth: 9999 }, props: { x: 1 } },
        bad: { id: "bad", tool: "trendline", instrumentId: "X", anchors: [{ time: "x", price: 1 }] },
        future: { ...make("future"), tool: "tool-from-the-future" },
      },
    });
    expect(out.order).toEqual(["good", "future"]);
    expect(out.byId.good.style.lineColor).toBe(DEFAULT_STYLE.lineColor);
    expect(out.byId.good.style.lineWidth).toBe(20);
    expect(out.byId.future.tool).toBe("tool-from-the-future");
  });

  it("sanitizeSnapshot tolerates old snapshots without drawings", () => {
    expect(sanitizeSnapshot({}).drawings).toEqual({ byId: {}, order: [] });
  });
});

describe("drawingPrefsSlice", () => {
  it("keeps recent colours unique and capped, and custom colours ordered", () => {
    const store = makeStore();
    for (let i = 0; i < 20; i++) store.dispatch(colorUsed(`#00000${(i % 10).toString(16)}0`.slice(0, 7)));
    store.dispatch(colorUsed("#ff0000"));
    store.dispatch(colorUsed("#ff0000"));
    const { recentColors } = store.getState().drawingPrefs;
    expect(recentColors[0]).toBe("#ff0000");
    expect(new Set(recentColors).size).toBe(recentColors.length);
    expect(recentColors.length).toBeLessThanOrEqual(12);
    store.dispatch(addCustomColor("#111111"));
    store.dispatch(addCustomColor("#222222"));
    store.dispatch(moveCustomColor({ from: 1, to: 0 }));
    expect(store.getState().drawingPrefs.customColors).toEqual(["#222222", "#111111"]);
  });

  it("sanitizes stored preferences", () => {
    const p = sanitizePrefs({ recentColors: ["#ffffff", "nope"], favorites: ["trendline", "bogus"], toolStyles: { bogus: {} }, magnet: "yes" });
    expect(p.recentColors).toHaveLength(1);
    expect(p.favorites).toEqual(["trendline"]);
    expect(p.toolStyles).toEqual({});
    expect(p.magnet).toBe(false);
  });
});

describe("drawing limit (performance safeguard)", () => {
  // Fill a workspace to the limit directly through the reducer, then try to add more.
  const fill = (n: number) => {
    let s = reducer(undefined, { type: "init" });
    const byId: Record<string, Drawing> = {};
    const order: string[] = [];
    for (let i = 0; i < n; i++) { const d = mk(`d${i}`); byId[d.id] = d; order.push(d.id); }
    s = { ...s, byId, order };
    return s;
  };
  const mk = (id: string): Drawing => ({ id, tool: "trendline", name: "Trend Line", instrumentId: "x", anchors: [{ time: 1, price: 1 }, { time: 2, price: 2 }], style: { ...DEFAULT_STYLE }, props: {}, visible: true, locked: false, createdAt: 0, updatedAt: 0 });

  it("refuses new drawings at the limit and records why", () => {
    const s = reducer(fill(DRAWING_LIMIT), addDrawing(mk("extra")));
    expect(s.order).toHaveLength(DRAWING_LIMIT);
    expect(s.byId.extra).toBeUndefined();
    expect(s.limitHitAt).not.toBeNull();
  });

  it("allows drawing up to the limit", () => {
    const s = reducer(fill(DRAWING_LIMIT - 1), addDrawing(mk("last")));
    expect(s.order).toHaveLength(DRAWING_LIMIT);
    expect(s.limitHitAt).toBeNull();
  });

  it("refuses a paste or duplicate that would go over, as a whole", () => {
    let s = fill(DRAWING_LIMIT - 1);
    s = reducer(s, setSelection(["d0", "d1"]));
    s = reducer(s, duplicateSelection({ dTime: 1, dPrice: 1 }));
    expect(s.order).toHaveLength(DRAWING_LIMIT - 1);
    expect(s.limitHitAt).not.toBeNull();
  });

  it("loading a workspace at the limit never drops drawings", () => {
    const data = fill(DRAWING_LIMIT);
    expect(sanitizeDrawings({ byId: data.byId, order: data.order }).order).toHaveLength(DRAWING_LIMIT);
  });
});
