import type { AuthUser } from "@/lib/auth/api";
import type { WorkspaceSnapshot } from "@/store/persistence/types";
import { apiRequest } from "./client";

/**
 * The endpoints cloud sync uses (docs/BACKEND.md on the `backend` branch). The API uses the
 * frontend's own field names and ids, so objects pass through without translation.
 */

export interface RemoteWorkspace {
  id: string;
  name: string;
  /** Goes up on every change to the workspace or anything in it. */
  version: number;
  updatedAt: string;
}

export interface RemoteWatchlist {
  id: string;
  name: string;
  position: number;
  instrumentIds: string[];
}

export interface RemotePreferences {
  theme: string;
  drawing_prefs: unknown;
  indicator_prefs: unknown;
}

export const getMe = () => apiRequest<{ user: AuthUser }>("GET", "/auth/me");
export const logoutSession = () => apiRequest<void>("POST", "/auth/logout");

export const listWorkspaces = () => apiRequest<RemoteWorkspace[]>("GET", "/workspaces");
export const getWorkspace = (id: string) => apiRequest<RemoteWorkspace>("GET", `/workspaces/${enc(id)}`);
export const createWorkspace = (id: string, name: string) => apiRequest<RemoteWorkspace>("POST", "/workspaces", { id, name });
export const renameWorkspace = (id: string, name: string) => apiRequest<RemoteWorkspace>("PATCH", `/workspaces/${enc(id)}`, { name });
export const deleteWorkspace = (id: string) => apiRequest<void>("DELETE", `/workspaces/${enc(id)}`);

export const getSnapshot = (id: string) =>
  apiRequest<{ id: string; name: string; version: number; snapshot: WorkspaceSnapshot }>("GET", `/workspaces/${enc(id)}/snapshot`);

/** With baseVersion, a save from a device that is behind gets 409 instead of overwriting. */
export const putSnapshot = (id: string, snapshot: WorkspaceSnapshot, baseVersion?: number) =>
  apiRequest<{ version: number }>("PUT", `/workspaces/${enc(id)}/snapshot`, { baseVersion, snapshot });

export const listWatchlists = () => apiRequest<RemoteWatchlist[]>("GET", "/watchlists");
export const createWatchlist = (w: Omit<RemoteWatchlist, "position"> & { position: number }) => apiRequest<RemoteWatchlist>("POST", "/watchlists", w);
export const updateWatchlist = (w: RemoteWatchlist) =>
  apiRequest<RemoteWatchlist>("PATCH", `/watchlists/${enc(w.id)}`, { name: w.name, position: w.position, instrumentIds: w.instrumentIds });
export const deleteWatchlist = (id: string) => apiRequest<void>("DELETE", `/watchlists/${enc(id)}`);

export const getPreferences = () => apiRequest<RemotePreferences>("GET", "/preferences");
export const updatePreferences = (p: Partial<RemotePreferences>) => apiRequest<RemotePreferences>("PATCH", "/preferences", p);

const enc = encodeURIComponent;
