import { nanoid } from "@reduxjs/toolkit";
import { ApiError } from "@/lib/api/client";
import * as api from "@/lib/api/cloud";
import type { AuthUser } from "@/lib/auth/api";

/** The logged-in user, with the id as a string (it is stored next to synced records). */
type SyncUser = AuthUser & { id: string };
import { THEMES, type Theme } from "@/config/theme";
import type { AppStore } from "../store";
import { signedIn, signedOut, syncStateChanged, type AccountState } from "../slices/accountSlice";
import type { WatchlistState } from "../slices/watchlistSlice";
import * as db from "./db";
import { sanitizeSnapshot } from "./snapshot";
import type { WorkspaceRecord } from "./types";
import { DIRTY_PREFS, DIRTY_WATCHLISTS, PENDING_DELETES, type CloudDelete, type WorkspaceService } from "./WorkspaceService";

/** Upload this long after the last local save, so a burst of edits becomes one request. */
const PUSH_DELAY_MS = 1500;
/** Look for changes from other devices at most this often (on focus / coming back online). */
const PULL_INTERVAL_MS = 30_000;
/** After a failed upload, try again after this long. */
const RETRY_MS = 20_000;
/** Which account the account-wide data on this device (watchlists, preferences) was last synced with. */
const LINKED_USER = "cloudUserId";

/**
 * Cloud sync: keeps this device's workspaces, watchlists and preferences in step with the
 * logged-in account (SRS §3.7.1). The app stays local-first: everything is saved to IndexedDB by
 * WorkspaceService as before, and this service copies it to the Django API in the background.
 * Without an account (or without a server) nothing here runs and the app works as before.
 *
 * Workspaces
 *   - Each record remembers the account and server `version` it was last synced at (record.cloud)
 *     and whether it has local changes (record.dirty).
 *   - Upload: PUT the whole snapshot with baseVersion = that version. If another device saved
 *     first, the server answers 409. Nothing is lost then: this device's copy becomes a new
 *     workspace "<name> (this device)" (it stays on screen) and the original takes the server's copy.
 *   - Download: on login, on focus and when coming back online, the account's list is compared with
 *     the device. New or newer workspaces are downloaded; workspaces deleted on another device are
 *     removed (unless this device changed them, then they are uploaded again).
 *   - Workspaces made before logging in are uploaded into the account, except an untouched
 *     starter workspace when the account already has workspaces.
 *
 * Watchlists and preferences are account-wide: local changes are uploaded; otherwise the
 * account's copy wins. The first time a device links to an account, the account's copy wins
 * if it has one.
 *
 * Logging out uploads what's left, then removes the account's workspaces from the device.
 */
export class CloudSync {
  private user: SyncUser | null = null;
  private started = false;
  private pushTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private lastPull = 0;
  /** One sync job at a time. */
  private running: Promise<void> = Promise.resolve();
  private stopListening: (() => void) | null = null;

  constructor(
    private readonly store: AppStore,
    private readonly workspaces: WorkspaceService,
  ) {}

  private setSync(sync: AccountState["sync"], error?: string) {
    const a = this.store.getState().account;
    if (a.sync !== sync || a.syncError !== (error ?? null)) this.store.dispatch(syncStateChanged({ sync, error }));
  }

  /** Find out who is logged in and, if someone is, sync. Call after WorkspaceService.init(). */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onWake);
      window.addEventListener("focus", this.onWake);
      document.addEventListener("visibilitychange", this.onVisibility);
    }
    await this.identify();
  }

  private async identify(): Promise<void> {
    try {
      const { user } = await api.getMe();
      this.user = { ...user, id: String(user.id) };
      this.store.dispatch(signedIn(this.user));
      this.stopListening ??= this.workspaces.onLocalChange(() => this.schedulePush());
      await this.sync({ full: true });
    } catch (err) {
      // 401: not logged in. 404 / 5xx / no connection: no accounts here (or offline) — the app works without.
      if (err instanceof ApiError && err.unreachable && this.user) this.setSync("offline");
      else this.store.dispatch(signedOut());
    }
  }

  private onWake = () => {
    if (this.store.getState().account.status === "checking") return;
    if (!this.user) {
      // Maybe the server came back, or the user logged in in another tab.
      if (Date.now() - this.lastPull > PULL_INTERVAL_MS) {
        this.lastPull = Date.now();
        void this.identify();
      }
      return;
    }
    if (Date.now() - this.lastPull > PULL_INTERVAL_MS || this.store.getState().account.sync === "offline") void this.sync({ full: true });
  };

  private onVisibility = () => {
    if (document.visibilityState === "visible") this.onWake();
    else if (this.user) void this.sync({ full: false }); // the tab may be closed; send what we have
  };

  private schedulePush() {
    if (!this.user) return;
    if (this.store.getState().account.sync !== "offline") this.setSync("pending");
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => void this.sync({ full: false }), PUSH_DELAY_MS);
  }

  /** Sync now (the "Sync now" button). */
  syncNow(): Promise<void> {
    return this.sync({ full: true });
  }

  /** full: also download changes from the account. Otherwise only upload local changes. */
  private sync({ full }: { full: boolean }): Promise<void> {
    clearTimeout(this.pushTimer);
    clearTimeout(this.retryTimer);
    this.running = this.running.then(() => this.run(full));
    return this.running;
  }

  private async run(full: boolean): Promise<void> {
    const user = this.user;
    if (!user) return;
    this.setSync("syncing");
    try {
      await this.sendDeletes(user);
      if (full) {
        this.lastPull = Date.now();
        await this.pullAccountSettings(user);
        await this.reconcileWorkspaces(user);
      }
      await this.pushAccountSettings(user);
      await this.pushWorkspaces(user);
      await db.setMeta(LINKED_USER, user.id);
      // Edits made while this ran are uploaded next.
      if (this.workspaces.hasUnsavedEdits || (await this.hasDirtyWorkspaces(user))) this.schedulePush();
      else this.setSync("synced");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return this.sessionEnded();
      if (err instanceof ApiError && err.unreachable) this.setSync("offline");
      else this.setSync("error", err instanceof Error ? err.message : "Sync failed");
      this.retryTimer = setTimeout(() => void this.sync({ full: false }), RETRY_MS);
    }
  }

  /** The login expired (refresh failed). Keep working locally; changes sync after the next login. */
  private sessionEnded() {
    this.user = null;
    this.store.dispatch(signedOut());
  }

  private async hasDirtyWorkspaces(user: SyncUser) {
    return (await db.listWorkspaces()).some((r) => r.dirty && (!r.cloud || r.cloud.userId === user.id));
  }

  // ------------------------------------------------------------------ workspaces

  private async sendDeletes(user: SyncUser) {
    const pending = (await db.getMeta<CloudDelete[]>(PENDING_DELETES)) ?? [];
    const mine = pending.filter((d) => d.userId === user.id);
    for (const d of mine) {
      try {
        await api.deleteWorkspace(d.id);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      const left = ((await db.getMeta<CloudDelete[]>(PENDING_DELETES)) ?? []).filter((x) => !(x.id === d.id && x.userId === d.userId));
      await db.setMeta(PENDING_DELETES, left);
    }
  }

  /** Compare the account's workspaces with this device's and download / drop what differs. */
  private async reconcileWorkspaces(user: SyncUser) {
    const remote = await api.listWorkspaces();
    const remoteById = new Map(remote.map((w) => [w.id, w]));

    // Download first (network), then change storage in one exclusive step.
    const local = await db.listWorkspaces();
    const localById = new Map(local.map((r) => [r.id, r]));
    const downloads = new Map<string, Awaited<ReturnType<typeof api.getSnapshot>>>();
    for (const w of remote) {
      const r = localById.get(w.id);
      const linked = r?.cloud?.userId === user.id;
      const behind = !r || !linked || r.cloud!.version !== w.version;
      if (behind && !r?.dirty) downloads.set(w.id, await api.getSnapshot(w.id));
    }

    await this.workspaces.exclusive(async () => {
      let activeChanged = false;
      const activeId = this.store.getState().workspace.activeId;
      const current = new Map((await db.listWorkspaces()).map((r) => [r.id, r]));

      for (const [id, d] of downloads) {
        const r = current.get(id);
        if (r?.dirty) continue; // edited while downloading: the upload sorts it out
        const now = Date.now();
        await db.putWorkspace({
          id,
          name: d.name,
          createdAt: r?.createdAt ?? now,
          updatedAt: now,
          snapshot: sanitizeSnapshot(d.snapshot),
          cloud: { userId: user.id, version: d.version, name: d.name },
          dirty: false,
          rev: r?.rev ?? 0,
        });
        if (id === activeId) activeChanged = true;
      }

      const accountHasWorkspaces = remote.length > 0;
      for (const r of current.values()) {
        if (remoteById.has(r.id)) continue;
        if (r.cloud && r.cloud.userId !== user.id) {
          // Synced with a different account earlier: it's in that account, not this one.
          await db.deleteWorkspaceRecord(r.id);
        } else if (r.cloud) {
          // Deleted on another device. Keep it only if this device changed it since.
          if (r.dirty) await db.putWorkspace({ ...r, cloud: undefined });
          else await db.deleteWorkspaceRecord(r.id);
        } else if (!r.dirty && !r.rev && accountHasWorkspaces) {
          // The untouched starter workspace of a new device: the account's workspaces replace it.
          await db.deleteWorkspaceRecord(r.id);
        }
        // Anything else is new on this device and gets uploaded.
      }
      await this.workspaces.reloadFromStorage(activeChanged);
    });
  }

  private async pushWorkspaces(user: SyncUser) {
    const records = (await db.listWorkspaces()).filter((r) => (r.dirty || !r.cloud) && (!r.cloud || r.cloud.userId === user.id));
    for (const r of records) await this.pushWorkspace(user, r);
  }

  private async pushWorkspace(user: SyncUser, r: WorkspaceRecord) {
    let link = r.cloud;
    if (!link) {
      const created = await createOrGet(r.id, r.name);
      // Ids are random and per account, so an existing one is this device's own earlier upload whose
      // answer was lost: continue from its version.
      link = { userId: user.id, version: created.version, name: created.name };
    } else if (link.name !== r.name) {
      const renamed = await api.renameWorkspace(r.id, r.name);
      link = { ...link, version: renamed.version === link.version + 1 ? renamed.version : link.version, name: renamed.name };
    }

    try {
      const { version } = await api.putSnapshot(r.id, r.snapshot, link.version);
      await this.workspaces.exclusive(async () => {
        const latest = await db.getWorkspace(r.id);
        if (!latest) return; // deleted meanwhile; the pending delete removes it from the account
        const unchanged = (latest.rev ?? 0) === (r.rev ?? 0);
        await db.putWorkspace({ ...latest, cloud: { userId: user.id, version, name: r.name }, dirty: !unchanged || latest.name !== r.name });
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) return this.resolveConflict(user, r.id);
      throw err;
    }
  }

  /**
   * Another device saved this workspace after we last synced it. Keep both: this device's
   * version becomes a new workspace (and stays on screen), the original takes the account's copy.
   */
  private async resolveConflict(user: SyncUser, id: string) {
    const server = await api.getSnapshot(id);
    const copyId = nanoid();
    await this.workspaces.exclusive(async () => {
      const mine = await db.getWorkspace(id);
      if (!mine) return;
      const wasActive = this.store.getState().workspace.activeId === id;
      await db.putWorkspace({ ...mine, id: copyId, name: copyName(mine.name), cloud: undefined, dirty: true, rev: 1, createdAt: Date.now() });
      await db.putWorkspace({
        id,
        name: server.name,
        createdAt: mine.createdAt,
        updatedAt: Date.now(),
        snapshot: sanitizeSnapshot(server.snapshot),
        cloud: { userId: user.id, version: server.version, name: server.name },
        dirty: false,
        rev: 0,
      });
      if (wasActive) await this.workspaces.adoptActive(copyId);
      await this.workspaces.reloadFromStorage(false);
    });
    const copy = await db.getWorkspace(copyId);
    if (copy) await this.pushWorkspace(user, copy);
  }

  // ------------------------------------------------------------------ watchlists and preferences

  private async pullAccountSettings(user: SyncUser) {
    const firstLink = (await db.getMeta<string>(LINKED_USER)) !== user.id;
    const [lists, prefs] = await Promise.all([api.listWatchlists(), api.getPreferences()]);
    const accountHasLists = lists.some((l) => l.instrumentIds.length > 0);
    const accountHasPrefs = isNonEmpty(prefs.drawing_prefs) || isNonEmpty(prefs.indicator_prefs);

    await this.workspaces.exclusive(async () => {
      const listsDirty = !!(await db.getMeta<boolean>(DIRTY_WATCHLISTS));
      const prefsDirty = !!(await db.getMeta<boolean>(DIRTY_PREFS));
      const takeLists = accountHasLists && (firstLink || !listsDirty);
      const takePrefs = accountHasPrefs && (firstLink || !prefsDirty);
      await this.workspaces.applyAccountSettings({
        lists: takeLists ? [...lists].sort((a, b) => a.position - b.position).map(({ id, name, instrumentIds }) => ({ id, name, instrumentIds })) : undefined,
        theme: takePrefs && (THEMES as readonly string[]).includes(prefs.theme) ? (prefs.theme as Theme) : undefined,
        prefs: takePrefs ? prefs.drawing_prefs : undefined,
        indicatorPrefs: takePrefs ? prefs.indicator_prefs : undefined,
      });
      // What's on the device now is either the account's copy (in step) or something to upload.
      await db.setMeta(DIRTY_WATCHLISTS, !takeLists);
      await db.setMeta(DIRTY_PREFS, !takePrefs);
    });
  }

  private async pushAccountSettings(user: SyncUser) {
    void user;
    const settings = this.workspaces.accountSettings();
    if (await db.getMeta<boolean>(DIRTY_WATCHLISTS)) {
      await db.setMeta(DIRTY_WATCHLISTS, false); // set again by any edit made while uploading
      try {
        await pushWatchlists(settings.lists);
      } catch (err) {
        await db.setMeta(DIRTY_WATCHLISTS, true);
        throw err;
      }
    }
    if (await db.getMeta<boolean>(DIRTY_PREFS)) {
      await db.setMeta(DIRTY_PREFS, false);
      try {
        await api.updatePreferences({ theme: settings.theme, drawing_prefs: settings.prefs, indicator_prefs: settings.indicatorPrefs });
      } catch (err) {
        await db.setMeta(DIRTY_PREFS, true);
        throw err;
      }
    }
  }

  // ------------------------------------------------------------------ logout

  /**
   * Upload what's left, end the session, and remove this account's data from the device (it may be
   * shared). Workspaces that never reached the account are kept. The page reloads afterwards.
   */
  async logout(): Promise<void> {
    const user = this.user;
    if (user) {
      try {
        await this.sync({ full: false });
      } catch {
        // logging out still works offline; unsent changes stay on the device
      }
    }
    try {
      await api.logoutSession();
    } catch {
      // the cookies are cleared by the server when it can be reached; nothing else to do here
    }
    this.user = null;
    if (user) {
      await this.workspaces.exclusive(async () => {
        for (const r of await db.listWorkspaces()) if (r.cloud?.userId === user.id && !r.dirty) await db.deleteWorkspaceRecord(r.id);
        await db.setMeta(LINKED_USER, null);
      });
    }
    this.store.dispatch(signedOut());
  }
}

/** POST the workspace; if the id is taken (an earlier upload got through but we didn't hear back), read it. */
async function createOrGet(id: string, name: string): Promise<{ version: number; name: string }> {
  try {
    return await api.createWorkspace(id, name);
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 400 && hasField(err.body, "id"))) throw err;
    return await api.getWorkspace(id);
  }
}

/** Make the account's watchlists exactly this list, in this order. */
async function pushWatchlists(lists: WatchlistState["lists"]) {
  const remote = await api.listWatchlists();
  const remoteIds = new Set(remote.map((l) => l.id));
  const localIds = new Set(lists.map((l) => l.id));
  for (const [position, l] of lists.entries()) {
    const body = { id: l.id, name: l.name, position, instrumentIds: l.instrumentIds };
    if (remoteIds.has(l.id)) await api.updateWatchlist(body);
    else await api.createWatchlist(body);
  }
  for (const l of remote) if (!localIds.has(l.id)) await api.deleteWatchlist(l.id);
}

const copyName = (name: string) => `${name.replace(/ \(this device\)$/, "").slice(0, 26)} (this device)`;
const isNonEmpty = (v: unknown) => !!v && typeof v === "object" && Object.keys(v).length > 0;
const hasField = (body: unknown, field: string) => !!body && typeof body === "object" && field in body;

const services = new WeakMap<AppStore, CloudSync>();

export function getCloudSync(store: AppStore, workspaces: WorkspaceService): CloudSync {
  let s = services.get(store);
  if (!s) {
    s = new CloudSync(store, workspaces);
    services.set(store, s);
  }
  return s;
}
