import type { AppearanceState } from "@/lib/appearance";
import type { DrawingsData } from "@/lib/drawing/sanitize";
import type { IndicatorsData } from "@/lib/indicators";
import type { ChartState } from "../slices/chartSlice";

/**
 * What a workspace remembers (SRS §3.7): chart settings, drawings and indicators.
 * sanitizeSnapshot fills in anything missing from older saves.
 */
export interface WorkspaceSnapshot {
  chart: ChartState;
  appearance: AppearanceState;
  activeWatchlistId: string | null;
  /** Chart drawings (Drawing Tools Spec §7.5). */
  drawings: DrawingsData;
  /** Indicator instances and panes (Indicator Engine SRS §16). */
  indicators: IndicatorsData;
}

/** A workspace as stored in IndexedDB. */
export interface WorkspaceRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  snapshot: WorkspaceSnapshot;
  /**
   * Set once the workspace is in an account: which account, the server version this device last
   * saw (sent as baseVersion, so a stale device can't overwrite newer work) and the name the
   * server has. Missing for workspaces that only exist on this device.
   */
  cloud?: CloudLink;
  /** True while this device has changes the account doesn't have yet. */
  dirty?: boolean;
  /** Goes up on every local save; lets sync tell whether the record changed while it was uploading. */
  rev?: number;
}

export interface CloudLink {
  userId: string;
  version: number;
  name: string;
}

/** A watchlist as stored in IndexedDB. `order` keeps the user's list order. */
export interface WatchlistRecord {
  id: string;
  name: string;
  instrumentIds: string[];
  order: number;
}
