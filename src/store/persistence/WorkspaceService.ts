import { nanoid } from "@reduxjs/toolkit";
import type { AppStore } from "../store";
import { workspaceApplied } from "../actions";
import { setTheme } from "../slices/uiSlice";
import { prefsLoaded, sanitizePrefs, type DrawingPrefsState } from "../slices/drawingPrefsSlice";
import { indicatorPrefsLoaded, sanitizeIndicatorPrefs, type IndicatorPrefsState } from "../slices/indicatorPrefsSlice";
import { DEFAULT_WATCHLIST_ID, watchlistsLoaded, type WatchlistState } from "../slices/watchlistSlice";
import {
  persistenceUnavailable,
  setSaveState,
  workspaceActivated,
  workspaceCreated,
  workspaceRemoved,
  workspaceRenamed,
  workspacesLoaded,
  workspaceSaved,
  type WorkspaceMeta,
} from "../slices/workspaceSlice";
import { THEMES, type Theme } from "@/config/theme";
import * as db from "./db";
import { defaultSnapshot, sanitizeSnapshot } from "./snapshot";
import type { WatchlistRecord, WorkspaceRecord, WorkspaceSnapshot } from "./types";

/** Changes are written this long after the last edit, so dragging/typing doesn't write on every event. */
const SAVE_DELAY_MS = 400;

/** What a local save touched; cloud sync listens for these to know what to upload. */
export type LocalChange = "workspace" | "watchlists" | "prefs" | "deleted";

/**
 * Connects the Redux store to IndexedDB (SRS §3.7, §3.7.1). Redux stays the single
 * source of truth for the UI; this service restores state at startup, autosaves
 * changes, and manages the workspace list. One instance per store.
 */
export class WorkspaceService {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  /** The parts of state last loaded or written; used to detect real changes. */
  private baseline: ReturnType<WorkspaceService["track"]>;
  private writtenWatchlists: WatchlistState["lists"] | null = null;
  private writtenPrefs: Pick<ReturnType<WorkspaceService["track"]>, "theme" | "prefs" | "indicatorPrefs"> = { theme: "dark", prefs: null!, indicatorPrefs: null! };
  private queue: Promise<void> = Promise.resolve();
  private listeners = new Set<(change: LocalChange) => void>();

  constructor(private readonly store: AppStore) {
    this.baseline = this.track();
  }

  private get state() {
    return this.store.getState();
  }

  private track() {
    const s = this.store.getState();
    return {
      chart: s.chart,
      appearance: s.appearance,
      watchlists: s.watchlists,
      theme: s.ui.theme,
      // Only the data part of drawings is saved; selection, clipboard and undo history are session-only.
      drawingsById: s.drawings.byId,
      drawingsOrder: s.drawings.order,
      prefs: s.drawingPrefs,
      indicators: s.indicators,
      indicatorPrefs: s.indicatorPrefs,
    };
  }

  private changed() {
    const a = this.baseline;
    const b = this.track();
    return (
      a.chart !== b.chart || a.appearance !== b.appearance || a.watchlists !== b.watchlists || a.theme !== b.theme ||
      a.drawingsById !== b.drawingsById || a.drawingsOrder !== b.drawingsOrder || a.prefs !== b.prefs ||
      a.indicators !== b.indicators || a.indicatorPrefs !== b.indicatorPrefs
    );
  }

  private snapshot(): WorkspaceSnapshot {
    const { chart, appearance, watchlists, drawings, indicators } = this.state;
    return { chart, appearance, activeWatchlistId: watchlists.activeId, drawings: { byId: drawings.byId, order: drawings.order }, indicators };
  }

  /** Restore saved state, then start autosaving. Safe to call more than once. */
  async init(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const { dispatch } = this.store;

    try {
      const [records, lists, activeId, theme, prefs, indicatorPrefs] = await Promise.all([
        db.listWorkspaces(),
        db.listWatchlists(),
        db.getMeta<string>("activeWorkspaceId"),
        db.getMeta<string>("theme"),
        db.getMeta<unknown>("drawingPrefs"),
        db.getMeta<unknown>("indicatorPrefs"),
      ]);
      dispatch(prefsLoaded(sanitizePrefs(prefs)));
      dispatch(indicatorPrefsLoaded(sanitizeIndicatorPrefs(indicatorPrefs)));

      if (lists.length > 0) {
        dispatch(watchlistsLoaded({ lists: lists.map(({ id, name, instrumentIds }) => ({ id, name, instrumentIds })), activeId: DEFAULT_WATCHLIST_ID }));
      }
      if (typeof theme === "string" && (THEMES as readonly string[]).includes(theme)) dispatch(setTheme(theme as Theme));

      let active: WorkspaceRecord | undefined = records.find((r) => r.id === activeId);
      active ??= [...records].sort((a, b) => b.updatedAt - a.updatedAt)[0];

      if (active) {
        const snapshot = sanitizeSnapshot(active.snapshot);
        dispatch(workspaceApplied(snapshot));
        dispatch(workspacesLoaded({ items: records.map(toMeta), activeId: active.id }));
      } else {
        // First run: save the current defaults as "Workspace 1".
        const now = Date.now();
        const first: WorkspaceRecord = { id: nanoid(), name: "Workspace 1", createdAt: now, updatedAt: now, snapshot: this.snapshot() };
        await db.putWorkspace(first);
        await db.setMeta("activeWorkspaceId", first.id);
        dispatch(workspacesLoaded({ items: [toMeta(first)], activeId: first.id }));
      }

      this.markWritten();
      this.store.subscribe(this.onChange);
      if (typeof document !== "undefined") {
        // Phones may close the tab without warning; write what we have when it's hidden.
        document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && void this.flush());
        window.addEventListener("pagehide", () => void this.flush());
      }
    } catch {
      // Storage blocked (private mode, quota, old browser): the app still works, it just can't save.
      dispatch(persistenceUnavailable());
    }
  }

  private onChange = () => {
    if (this.state.workspace.status !== "ready" || !this.changed()) return;
    if (this.state.workspace.saveState !== "saving") this.store.dispatch(setSaveState("saving"));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  };

  /** Write any pending changes now. Resolves when the write has finished. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.state.workspace.status !== "ready" || !this.changed()) return this.queue;
    const current = this.track();
    this.baseline = current;
    this.queue = this.queue.then(() => this.write(current)).catch(() => undefined);
    return this.queue;
  }

  private async write(current: ReturnType<WorkspaceService["track"]>): Promise<void> {
    const { dispatch } = this.store;
    const { activeId, items } = this.state.workspace;
    const meta = items.find((i) => i.id === activeId);
    if (!activeId || !meta) return;
    try {
      const updatedAt = Date.now();
      const previous = await db.getWorkspace(activeId);
      await db.putWorkspace({
        ...previous,
        id: activeId,
        name: meta.name,
        createdAt: meta.createdAt,
        updatedAt,
        dirty: true,
        rev: (previous?.rev ?? 0) + 1,
        snapshot: {
          chart: current.chart,
          appearance: current.appearance,
          activeWatchlistId: current.watchlists.activeId,
          drawings: { byId: current.drawingsById, order: current.drawingsOrder },
          indicators: current.indicators,
        },
      });
      const changes: LocalChange[] = ["workspace"];
      if (this.writtenWatchlists !== current.watchlists.lists) {
        await db.replaceWatchlists(current.watchlists.lists.map(toWatchlistRecord));
        await db.setMeta(DIRTY_WATCHLISTS, true);
        this.writtenWatchlists = current.watchlists.lists;
        changes.push("watchlists");
      }
      const prefsChanged =
        current.theme !== this.writtenPrefs.theme || current.prefs !== this.writtenPrefs.prefs || current.indicatorPrefs !== this.writtenPrefs.indicatorPrefs;
      await db.setMeta("theme", current.theme);
      if (current.prefs.loaded) await db.setMeta("drawingPrefs", stripPrefs(current.prefs));
      if (current.indicatorPrefs.loaded) await db.setMeta("indicatorPrefs", stripIndicatorPrefs(current.indicatorPrefs));
      if (prefsChanged) {
        await db.setMeta(DIRTY_PREFS, true);
        this.writtenPrefs = { theme: current.theme, prefs: current.prefs, indicatorPrefs: current.indicatorPrefs };
        changes.push("prefs");
      }
      dispatch(workspaceSaved({ id: activeId, updatedAt }));
      changes.forEach((c) => this.emit(c));
    } catch {
      dispatch(setSaveState("error"));
    }
  }

  /** After applying a loaded snapshot, don't treat it as a user edit. */
  private rebase() {
    this.baseline = this.track();
  }

  /** Everything in the store now matches storage. */
  private markWritten() {
    const t = this.track();
    this.baseline = t;
    this.writtenWatchlists = t.watchlists.lists;
    this.writtenPrefs = { theme: t.theme, prefs: t.prefs, indicatorPrefs: t.indicatorPrefs };
  }

  // ------------------------------------------------------------------ used by cloud sync

  /** Be told after local saves, creates, renames and deletes. Returns an unsubscribe function. */
  onLocalChange(listener: (change: LocalChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(change: LocalChange) {
    this.listeners.forEach((l) => l(change));
  }

  /**
   * Run `task` with every pending local edit written first and no local save running alongside,
   * so storage can be changed underneath without losing an edit.
   */
  exclusive<T>(task: () => Promise<T>): Promise<T> {
    clearTimeout(this.timer);
    if (this.state.workspace.status === "ready" && this.changed()) {
      const current = this.track();
      this.baseline = current;
      this.queue = this.queue.then(() => this.write(current)).catch(() => undefined);
    }
    const run = this.queue.then(task);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  /** True when the user has edited something that isn't written yet. */
  get hasUnsavedEdits(): boolean {
    return this.state.workspace.status === "ready" && this.changed();
  }

  /**
   * Re-read the workspace list after storage was changed underneath (call inside `exclusive`).
   * The active workspace is reapplied when `reapply` says it changed, or when it no longer exists.
   */
  async reloadFromStorage(reapply = false): Promise<void> {
    const { dispatch } = this.store;
    let records = await db.listWorkspaces();
    if (records.length === 0) {
      const now = Date.now();
      const first: WorkspaceRecord = { id: nanoid(), name: "Workspace 1", createdAt: now, updatedAt: now, snapshot: defaultSnapshot(this.state.watchlists.activeId) };
      await db.putWorkspace(first);
      records = [first];
    }
    const currentId = this.state.workspace.activeId;
    let active = records.find((r) => r.id === currentId);
    if (!active) {
      active = [...records].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      reapply = true;
    }
    await db.setMeta("activeWorkspaceId", active.id);
    if (reapply) dispatch(workspaceApplied(sanitizeSnapshot(active.snapshot)));
    dispatch(workspacesLoaded({ items: records.map(toMeta), activeId: active.id }));
    this.rebase();
  }

  /** Make `id` the active workspace without loading it (its snapshot is already on screen). Inside `exclusive`. */
  async adoptActive(id: string): Promise<void> {
    await db.setMeta("activeWorkspaceId", id);
    this.store.dispatch(workspaceActivated(id));
  }

  /** Apply account-wide settings that came from the server, and store them (inside `exclusive`). */
  async applyAccountSettings(s: { lists?: WatchlistState["lists"]; theme?: Theme; prefs?: unknown; indicatorPrefs?: unknown }): Promise<void> {
    const { dispatch } = this.store;
    if (s.lists?.length) {
      dispatch(watchlistsLoaded({ lists: s.lists, activeId: this.state.watchlists.activeId }));
      await db.replaceWatchlists(this.state.watchlists.lists.map(toWatchlistRecord));
    }
    if (s.theme) {
      dispatch(setTheme(s.theme));
      await db.setMeta("theme", s.theme);
    }
    if (s.prefs !== undefined) {
      dispatch(prefsLoaded(sanitizePrefs(s.prefs)));
      await db.setMeta("drawingPrefs", stripPrefs(this.state.drawingPrefs));
    }
    if (s.indicatorPrefs !== undefined) {
      dispatch(indicatorPrefsLoaded(sanitizeIndicatorPrefs(s.indicatorPrefs)));
      await db.setMeta("indicatorPrefs", stripIndicatorPrefs(this.state.indicatorPrefs));
    }
    this.markWritten();
  }

  /** Current account-wide settings, as stored. */
  accountSettings() {
    const s = this.state;
    return { lists: s.watchlists.lists, theme: s.ui.theme, prefs: stripPrefs(s.drawingPrefs), indicatorPrefs: stripIndicatorPrefs(s.indicatorPrefs) };
  }

  async create(name?: string): Promise<void> {
    await this.flush();
    const { dispatch } = this.store;
    // Strictly after every existing workspace, so the list order never ties.
    const now = Math.max(Date.now(), ...this.state.workspace.items.map((i) => i.createdAt + 1));
    const id = nanoid();
    const title = name?.trim() || `Workspace ${this.state.workspace.items.length + 1}`;
    const snapshot = defaultSnapshot(this.state.watchlists.activeId);
    try {
      await db.putWorkspace({ id, name: title, createdAt: now, updatedAt: now, snapshot, dirty: true, rev: 1 });
      await db.setMeta("activeWorkspaceId", id);
    } catch {
      dispatch(setSaveState("error"));
      return;
    }
    dispatch(workspaceCreated({ id, name: title, createdAt: now, updatedAt: now }));
    dispatch(workspaceApplied(snapshot));
    dispatch(workspaceActivated(id));
    this.rebase();
    this.emit("workspace");
  }

  async switchTo(id: string): Promise<void> {
    if (id === this.state.workspace.activeId) return;
    await this.flush();
    const { dispatch } = this.store;
    try {
      const record = await db.getWorkspace(id);
      if (!record) return;
      await db.setMeta("activeWorkspaceId", id);
      dispatch(workspaceApplied(sanitizeSnapshot(record.snapshot)));
      dispatch(workspaceActivated(id));
      this.rebase();
    } catch {
      dispatch(setSaveState("error"));
    }
  }

  async rename(id: string, name: string): Promise<void> {
    const title = name.trim();
    if (!title) return;
    await this.flush();
    try {
      const record = await db.getWorkspace(id);
      if (record) await db.putWorkspace({ ...record, name: title, dirty: true, rev: (record.rev ?? 0) + 1 });
      this.store.dispatch(workspaceRenamed({ id, name: title }));
      this.emit("workspace");
    } catch {
      this.store.dispatch(setSaveState("error"));
    }
  }

  /** The last workspace can't be deleted. Deleting the active one switches to the most recent other. */
  async remove(id: string): Promise<void> {
    const { items, activeId } = this.state.workspace;
    if (items.length <= 1) return;
    if (id === activeId) {
      const next = [...items].filter((i) => i.id !== id).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      await this.switchTo(next.id);
    }
    try {
      const record = await db.getWorkspace(id);
      // Remember to delete it from the account too (also works if that happens later, offline).
      if (record?.cloud) await db.setMeta(PENDING_DELETES, [...((await db.getMeta<CloudDelete[]>(PENDING_DELETES)) ?? []), { id, userId: record.cloud.userId }]);
      await db.deleteWorkspaceRecord(id);
      this.store.dispatch(workspaceRemoved(id));
      if (record?.cloud) this.emit("deleted");
    } catch {
      this.store.dispatch(setSaveState("error"));
    }
  }
}

/** Preferences as stored (without the in-memory `loaded` flag). */
const stripPrefs = (prefs: DrawingPrefsState): Omit<DrawingPrefsState, "loaded"> => {
  const { loaded, ...rest } = prefs;
  void loaded;
  return rest;
};

const toMeta = ({ id, name, createdAt, updatedAt }: WorkspaceRecord): WorkspaceMeta => ({ id, name, createdAt, updatedAt });
const toWatchlistRecord = (l: WatchlistState["lists"][number], order: number): WatchlistRecord => ({ ...l, order });

/** Meta keys shared with cloud sync. */
export const DIRTY_WATCHLISTS = "cloudDirtyWatchlists";
export const DIRTY_PREFS = "cloudDirtyPrefs";
export const PENDING_DELETES = "cloudPendingDeletes";
export interface CloudDelete {
  id: string;
  userId: string;
}

const services = new WeakMap<AppStore, WorkspaceService>();

/** The one WorkspaceService for a store. */
export function getWorkspaceService(store: AppStore): WorkspaceService {
  let service = services.get(store);
  if (!service) {
    service = new WorkspaceService(store);
    services.set(store, service);
  }
  return service;
}

const stripIndicatorPrefs = (prefs: IndicatorPrefsState): Omit<IndicatorPrefsState, "loaded"> => ({ favorites: prefs.favorites, recent: prefs.recent });
