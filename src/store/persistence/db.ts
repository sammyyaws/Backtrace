import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { WatchlistRecord, WorkspaceRecord } from "./types";

/**
 * Local-first storage (SRS §2.2, §3.7.1). Plain async functions over IndexedDB;
 * nothing here knows about Redux. When cloud sync arrives it reads and writes
 * through the same records.
 */
interface SaysTicksDB extends DBSchema {
  workspaces: { key: string; value: WorkspaceRecord };
  watchlists: { key: string; value: WatchlistRecord };
  /** Small key/value settings (active workspace, theme). */
  meta: { key: string; value: unknown };
}

// Named before the app became SaysTicks. Kept so saved workspaces and watchlists survive the rename;
// it is never shown to users.
const DB_NAME = "backtrace";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<SaysTicksDB>> | null = null;

function getDb() {
  dbPromise ??= openDB<SaysTicksDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      // Add new stores / indexes in a new version block; never edit this one.
      db.createObjectStore("workspaces", { keyPath: "id" });
      db.createObjectStore("watchlists", { keyPath: "id" });
      db.createObjectStore("meta");
    },
  }).catch((err) => {
    dbPromise = null; // allow a retry on the next call
    throw err;
  });
  return dbPromise;
}

/** Oldest first, so the list keeps a stable order across reloads. */
export async function listWorkspaces(): Promise<WorkspaceRecord[]> {
  const all = await (await getDb()).getAll("workspaces");
  return all.sort((a, b) => a.createdAt - b.createdAt);
}

export async function getWorkspace(id: string): Promise<WorkspaceRecord | undefined> {
  return (await getDb()).get("workspaces", id);
}

export async function putWorkspace(record: WorkspaceRecord): Promise<void> {
  await (await getDb()).put("workspaces", record);
}

export async function deleteWorkspaceRecord(id: string): Promise<void> {
  await (await getDb()).delete("workspaces", id);
}

export async function listWatchlists(): Promise<WatchlistRecord[]> {
  const all = await (await getDb()).getAll("watchlists");
  return all.sort((a, b) => a.order - b.order);
}

/** Replace all watchlists in one transaction, so a failure never leaves a half-written set. */
export async function replaceWatchlists(lists: WatchlistRecord[]): Promise<void> {
  const tx = (await getDb()).transaction("watchlists", "readwrite");
  await tx.store.clear();
  await Promise.all(lists.map((l) => tx.store.put(l)));
  await tx.done;
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await getDb()).get("meta", key)) as T | undefined;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await (await getDb()).put("meta", value, key);
}
