import { describe, expect, it } from "vitest";
import reducer, {
  addToWatchlist,
  createWatchlist,
  deleteWatchlist,
  moveInWatchlist,
  removeFromWatchlist,
  renameWatchlist,
  setActiveWatchlist,
  watchlistsLoaded,
  DEFAULT_WATCHLIST_ID,
  type WatchlistState,
} from "./watchlistSlice";
import { workspaceApplied } from "../actions";
import { defaultSnapshot } from "../persistence/snapshot";

const start = (): WatchlistState => ({
  lists: [
    { id: "a", name: "A", instrumentIds: ["x", "y", "z"] },
    { id: "b", name: "B", instrumentIds: [] },
  ],
  activeId: "a",
});

describe("watchlist reducer", () => {
  it("starts with a default list so the sidebar is never empty", () => {
    const s = reducer(undefined, { type: "init" });
    expect(s.activeId).toBe(DEFAULT_WATCHLIST_ID);
    expect(s.lists[0].instrumentIds.length).toBeGreaterThan(0);
  });

  it("creates and activates a list, ignoring blank names", () => {
    const created = reducer(start(), createWatchlist("  Crypto  "));
    expect(created.lists.at(-1)?.name).toBe("Crypto");
    expect(created.activeId).toBe(created.lists.at(-1)?.id);
    expect(reducer(start(), createWatchlist("   ")).lists).toHaveLength(2);
  });

  it("renames a list", () => {
    expect(reducer(start(), renameWatchlist({ id: "a", name: "Mine" })).lists[0].name).toBe("Mine");
    expect(reducer(start(), renameWatchlist({ id: "a", name: " " })).lists[0].name).toBe("A");
  });

  it("deletes a list, moves the active one, and keeps the last list", () => {
    const afterDelete = reducer(start(), deleteWatchlist("a"));
    expect(afterDelete.lists.map((l) => l.id)).toEqual(["b"]);
    expect(afterDelete.activeId).toBe("b");
    expect(reducer(afterDelete, deleteWatchlist("b")).lists).toHaveLength(1);
  });

  it("adds without duplicates and removes instruments", () => {
    let s = reducer(start(), addToWatchlist({ listId: "b", instrumentId: "q" }));
    s = reducer(s, addToWatchlist({ listId: "b", instrumentId: "q" }));
    expect(s.lists[1].instrumentIds).toEqual(["q"]);
    s = reducer(s, removeFromWatchlist({ listId: "a", instrumentId: "y" }));
    expect(s.lists[0].instrumentIds).toEqual(["x", "z"]);
  });

  it("reorders instruments and ignores out-of-range moves", () => {
    expect(reducer(start(), moveInWatchlist({ listId: "a", from: 0, to: 2 })).lists[0].instrumentIds).toEqual(["y", "z", "x"]);
    expect(reducer(start(), moveInWatchlist({ listId: "a", from: 0, to: 9 })).lists[0].instrumentIds).toEqual(["x", "y", "z"]);
  });

  it("only activates lists that exist", () => {
    expect(reducer(start(), setActiveWatchlist("b")).activeId).toBe("b");
    expect(reducer(start(), setActiveWatchlist("nope")).activeId).toBe("a");
  });

  it("loads saved lists, falling back to the first if the active id is gone", () => {
    const loaded = reducer(start(), watchlistsLoaded({ lists: [{ id: "k", name: "K", instrumentIds: [] }], activeId: "gone" }));
    expect(loaded.activeId).toBe("k");
    expect(reducer(start(), watchlistsLoaded({ lists: [], activeId: "a" })).lists).toHaveLength(2);
  });

  it("drops the old placeholder symbols from saved lists", () => {
    const ids = ["binance:BTCUSDT", "unassigned:US30", "deriv:R_75", "unassigned:EURUSD"];
    const loaded = reducer(start(), watchlistsLoaded({ lists: [{ id: "k", name: "K", instrumentIds: ids }], activeId: "k" }));
    expect(loaded.lists[0].instrumentIds).toEqual(["binance:BTCUSDT", "deriv:R_75"]);
  });

  it("follows the active watchlist saved in a workspace", () => {
    expect(reducer(start(), workspaceApplied(defaultSnapshot("b"))).activeId).toBe("b");
    expect(reducer(start(), workspaceApplied(defaultSnapshot("missing"))).activeId).toBe("a");
  });
});

describe("history-only sources stay off watchlists", () => {
  it("drops Dukascopy symbols when lists load and refuses to add them", () => {
    let s = reducer(undefined, watchlistsLoaded({ lists: [{ id: "a", name: "A", instrumentIds: ["binance:BTCUSDT", "dukascopy:EURUSD"] }], activeId: "a" }));
    expect(s.lists[0].instrumentIds).toEqual(["binance:BTCUSDT"]);
    s = reducer(s, addToWatchlist({ listId: "a", instrumentId: "dukascopy:USDJPY" }));
    expect(s.lists[0].instrumentIds).toEqual(["binance:BTCUSDT"]);
  });
});
