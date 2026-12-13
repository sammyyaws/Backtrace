import { describe, expect, it } from "vitest";
import { MAIN_PANE, defaultParams, getIndicator, sanitizeIndicators, EMPTY_INDICATORS } from "@/lib/indicators";
import { workspaceApplied } from "../actions";
import { defaultSnapshot, sanitizeSnapshot } from "../persistence/snapshot";
import { makeStore } from "../store";
import {
  addIndicator, closePane, duplicateIndicator, moveIndicator, movePane, removeIndicator, reorderIndicator, resetIndicator,
  setIndicatorLocked, setIndicatorVisible, setPaneSizes, updateIndicator,
} from "./indicatorsSlice";

/** Management layer rules (Indicator Engine SRS §4, §7.3, §8, §16). */

const setup = () => {
  const store = makeStore();
  const s = () => store.getState().indicators;
  const idOf = (type: string, nth = 0) => s().order.filter((id) => s().byId[id].type === type)[nth];
  return { store, s, idOf };
};

describe("indicators slice", () => {
  it("places overlays on the main chart and others in new panes", () => {
    const { store, s, idOf } = setup();
    store.dispatch(addIndicator("ema"));
    store.dispatch(addIndicator("rsi"));
    store.dispatch(addIndicator("rsi"));
    expect(s().byId[idOf("ema")].paneId).toBe(MAIN_PANE);
    expect(s().panes).toHaveLength(2);
    expect(s().byId[idOf("rsi", 0)].paneId).not.toBe(s().byId[idOf("rsi", 1)].paneId);
  });

  it("keeps instances of one type independent", () => {
    const { store, s, idOf } = setup();
    store.dispatch(addIndicator("ema"));
    store.dispatch(addIndicator("ema"));
    store.dispatch(updateIndicator({ id: idOf("ema", 0), params: { ...defaultParams(getIndicator("ema")!), length: 200 } }));
    expect(s().byId[idOf("ema", 0)].params.length).toBe(200);
    expect(s().byId[idOf("ema", 1)].params.length).toBe(20);
  });

  it("re-validates params on save", () => {
    const { store, s, idOf } = setup();
    store.dispatch(addIndicator("ema"));
    store.dispatch(updateIndicator({ id: idOf("ema"), params: { length: -5, source: "nonsense", offset: 0 } }));
    expect(s().byId[idOf("ema")].params).toMatchObject({ length: 20, source: "close" });
  });

  it("only moves into compatible panes and removes empty panes", () => {
    const { store, s, idOf } = setup();
    store.dispatch(addIndicator("rsi"));
    store.dispatch(addIndicator("stoch"));
    store.dispatch(addIndicator("macd"));
    const rsiPane = s().byId[idOf("rsi")].paneId;
    store.dispatch(moveIndicator({ id: idOf("macd"), target: rsiPane }));
    expect(s().byId[idOf("macd")].paneId).not.toBe(rsiPane); // different scale group: refused
    store.dispatch(moveIndicator({ id: idOf("rsi"), target: MAIN_PANE }));
    expect(s().byId[idOf("rsi")].paneId).toBe(rsiPane); // RSI can't be an overlay
    store.dispatch(moveIndicator({ id: idOf("stoch"), target: rsiPane }));
    expect(s().byId[idOf("stoch")].paneId).toBe(rsiPane);
    expect(s().panes).toHaveLength(2); // stochastic's old pane was removed
    store.dispatch(moveIndicator({ id: idOf("stoch"), target: "new" }));
    expect(s().panes).toHaveLength(3);
  });

  it("lock blocks edits, moves and removal but not hiding", () => {
    const { store, s, idOf } = setup();
    store.dispatch(addIndicator("ema"));
    const id = idOf("ema");
    store.dispatch(setIndicatorLocked({ id, locked: true }));
    store.dispatch(updateIndicator({ id, params: { length: 99, source: "close", offset: 0 } }));
    store.dispatch(removeIndicator(id));
    store.dispatch(moveIndicator({ id, target: "new" }));
    store.dispatch(resetIndicator(id));
    store.dispatch(setIndicatorVisible({ id, visible: false }));
    expect(s().byId[id]).toMatchObject({ params: { length: 20 }, paneId: MAIN_PANE, visible: false });
  });

  it("duplicates with the same settings, unlocked, next to the original", () => {
    const { store, s, idOf } = setup();
    store.dispatch(addIndicator("macd"));
    store.dispatch(addIndicator("rsi"));
    store.dispatch(updateIndicator({ id: idOf("macd"), params: { ...defaultParams(getIndicator("macd")!), fast: 5 } }));
    store.dispatch(setIndicatorLocked({ id: idOf("macd"), locked: true }));
    store.dispatch(duplicateIndicator(idOf("macd")));
    const [a, b] = [idOf("macd", 0), idOf("macd", 1)];
    expect(s().order.indexOf(b)).toBe(s().order.indexOf(a) + 1);
    expect(s().byId[b]).toMatchObject({ params: { fast: 5 }, locked: false });
    expect(s().panes.map((p) => p.id).indexOf(s().byId[b].paneId)).toBe(1); // right under the original's pane
  });

  it("reorders indicators within a pane and panes among themselves", () => {
    const { store, s, idOf } = setup();
    store.dispatch(addIndicator("ema"));
    store.dispatch(addIndicator("sma"));
    store.dispatch(addIndicator("rsi"));
    store.dispatch(addIndicator("macd"));
    store.dispatch(reorderIndicator({ id: idOf("sma"), dir: -1 }));
    expect(s().order.slice(0, 2).map((id) => s().byId[id].type)).toEqual(["sma", "ema"]);
    const [p1, p2] = s().panes.map((p) => p.id);
    store.dispatch(movePane({ paneId: p2, dir: -1 }));
    expect(s().panes.map((p) => p.id)).toEqual([p2, p1]);
  });

  it("stores pane sizes and closes a pane's unlocked indicators", () => {
    const { store, s, idOf } = setup();
    store.dispatch(addIndicator("rsi"));
    const pane = s().byId[idOf("rsi")].paneId;
    store.dispatch(setPaneSizes({ mainSize: 4, sizes: { [pane]: 1.5 } }));
    expect(s().mainSize).toBe(4);
    expect(s().panes[0].size).toBe(1.5);
    store.dispatch(closePane(pane));
    expect(s().order).toHaveLength(0);
    expect(s().panes).toHaveLength(0);
  });

  it("is replaced when a workspace is loaded", () => {
    const { store, s } = setup();
    store.dispatch(addIndicator("ema"));
    store.dispatch(workspaceApplied(defaultSnapshot(null)));
    expect(s()).toEqual(EMPTY_INDICATORS);
  });
});

describe("saved indicator data", () => {
  it("keeps unknown indicator types, repairs bad params and styles, and fixes missing panes", () => {
    const data = sanitizeIndicators({
      byId: {
        a: { type: "ema", params: { length: "x", source: "close" }, styles: { outputs: { ma: { color: "red", lineWidth: 3 } } }, paneId: "main" },
        b: { type: "from-the-future", params: { magic: 1 }, styles: {}, paneId: "gone" },
        c: { type: "rsi", params: {}, paneId: "main" }, // RSI can't be an overlay: gets its own pane
        d: "garbage",
      },
      order: ["a", "b", "c", "d", "missing"],
      panes: [{ id: "unused" }],
      mainSize: -1,
    });
    expect(data.order).toEqual(["a", "b", "c"]);
    expect(data.byId.a.params.length).toBe(20);
    expect(data.byId.a.styles.outputs.ma).toMatchObject({ color: "#ff6d00", lineWidth: 3 });
    expect(data.byId.b).toMatchObject({ type: "from-the-future", params: { magic: 1 } });
    expect(data.byId.c.paneId).not.toBe(MAIN_PANE);
    expect(data.panes.map((p) => p.id).sort()).toEqual([data.byId.b.paneId, data.byId.c.paneId].sort());
    expect(data.mainSize).toBe(3);
  });

  it("older workspaces without indicators load with none", () => {
    expect(sanitizeSnapshot({ chart: {}, drawings: {} }).indicators).toEqual(EMPTY_INDICATORS);
  });
});
