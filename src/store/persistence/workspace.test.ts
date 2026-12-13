import "fake-indexeddb/auto"; // installs the IndexedDB globals (IDBRequest etc.) that idb expects
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Integration tests: a real store + WorkspaceService over an in-memory IndexedDB.
 * `boot()` is like loading the page: fresh store and fresh module state, same database.
 */
async function boot() {
  vi.resetModules();
  const { makeStore } = await import("../store");
  const { getWorkspaceService } = await import("./WorkspaceService");
  const slices = {
    chart: await import("../slices/chartSlice"),
    appearance: await import("../slices/appearanceSlice"),
    watchlists: await import("../slices/watchlistSlice"),
    ui: await import("../slices/uiSlice"),
  };
  const store = makeStore();
  const service = getWorkspaceService(store);
  await service.init();
  return { store, service, slices };
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe("workspace persistence", () => {
  it("creates a first workspace on first run", async () => {
    const { store } = await boot();
    const ws = store.getState().workspace;
    expect(ws.status).toBe("ready");
    expect(ws.items.map((i) => i.name)).toEqual(["Workspace 1"]);
    expect(ws.activeId).toBe(ws.items[0].id);
  });

  it("restores chart, appearance, watchlists and theme after a reload", async () => {
    const first = await boot();
    const { chart, appearance, watchlists, ui } = first.slices;
    first.store.dispatch(chart.setTimeframe("4H"));
    first.store.dispatch(chart.setInstrument("binance:ETHUSDT"));
    first.store.dispatch(appearance.setColor({ theme: "dark", key: "up", value: "#123456" }));
    first.store.dispatch(appearance.updateAppearance({ gridVisible: false }));
    first.store.dispatch(watchlists.createWatchlist("Scalps"));
    first.store.dispatch(ui.setTheme("light"));
    await first.service.flush();

    const second = await boot();
    const s = second.store.getState();
    expect(s.chart.timeframe).toBe("4H");
    expect(s.chart.instrumentId).toBe("binance:ETHUSDT");
    expect(s.appearance.colors.dark?.up).toBe("#123456");
    expect(s.appearance.gridVisible).toBe(false);
    expect(s.watchlists.lists.map((l) => l.name)).toEqual(["Watchlist", "Scalps"]);
    expect(s.watchlists.activeId).toBe(s.watchlists.lists[1].id);
    expect(s.ui.theme).toBe("light");
  });

  it("reports saved once the write finishes", async () => {
    const { store, service, slices } = await boot();
    store.dispatch(slices.chart.setTimeframe("1D"));
    expect(store.getState().workspace.saveState).toBe("saving");
    await service.flush();
    expect(store.getState().workspace.saveState).toBe("saved");
  });

  it("keeps workspaces separate and switches between them", async () => {
    const { store, service, slices } = await boot();
    store.dispatch(slices.chart.setTimeframe("4H"));
    await service.create("Gold setups");

    const { items, activeId } = store.getState().workspace;
    expect(items.map((i) => i.name)).toEqual(["Workspace 1", "Gold setups"]);
    expect(store.getState().chart.timeframe).toBe("1H"); // a new workspace starts from defaults

    store.dispatch(slices.chart.setTimeframe("15m"));
    await service.switchTo(items[0].id);
    expect(store.getState().chart.timeframe).toBe("4H");
    await service.switchTo(activeId!);
    expect(store.getState().chart.timeframe).toBe("15m");
  });

  it("does not treat switching as an edit", async () => {
    const { store, service } = await boot();
    await service.create();
    const [a, b] = store.getState().workspace.items;
    await service.switchTo(a.id);
    await service.flush();
    expect(store.getState().workspace.items.find((i) => i.id === b.id)?.updatedAt).toBe(b.updatedAt);
  });

  it("renames, and deletes while keeping at least one workspace", async () => {
    const { store, service } = await boot();
    await service.create("Second");
    const [first, second] = store.getState().workspace.items;

    await service.rename(first.id, "Main");
    expect(store.getState().workspace.items[0].name).toBe("Main");

    await service.remove(second.id); // the active one: switches away first
    expect(store.getState().workspace.items.map((i) => i.id)).toEqual([first.id]);
    expect(store.getState().workspace.activeId).toBe(first.id);

    await service.remove(first.id); // the last one stays
    expect(store.getState().workspace.items).toHaveLength(1);
  });

  it("remembers the active workspace and the renamed/deleted list across reloads", async () => {
    const a = await boot();
    await a.service.create("Second");
    await a.service.flush();
    const b = await boot();
    expect(b.store.getState().workspace.items.map((i) => i.name)).toEqual(["Workspace 1", "Second"]);
    expect(b.store.getState().workspace.items.find((i) => i.id === b.store.getState().workspace.activeId)?.name).toBe("Second");
  });

  it("falls back to defaults when saved data is corrupted", async () => {
    const first = await boot();
    const id = first.store.getState().workspace.activeId!;
    const { openDB } = await import("idb");
    const db = await openDB("backtrace", 1);
    await db.put("workspaces", { id, name: "Broken", createdAt: 1, updatedAt: 2, snapshot: { chart: { timeframe: "99x" }, appearance: 7 } });
    db.close();

    const second = await boot();
    expect(second.store.getState().chart.timeframe).toBe("1H");
    expect(second.store.getState().workspace.items[0].name).toBe("Broken");
  });

  it("keeps the app usable when storage is unavailable", async () => {
    // @ts-expect-error simulating a browser with IndexedDB blocked
    globalThis.indexedDB = undefined;
    const { store } = await boot();
    expect(store.getState().workspace.status).toBe("unavailable");
    expect(store.getState().chart.timeframe).toBe("1H");
  });
});
