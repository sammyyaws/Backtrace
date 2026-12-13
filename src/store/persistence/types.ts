import type { AppearanceState } from "@/lib/appearance";
import type { DrawingsData } from "@/lib/drawing/sanitize";
import type { ChartState } from "../slices/chartSlice";

/**
 * What a workspace remembers (SRS §3.7). Drawings are stored here; indicators will be added
 * in Phase 2; sanitizeSnapshot fills in anything missing from older saves.
 */
export interface WorkspaceSnapshot {
  chart: ChartState;
  appearance: AppearanceState;
  activeWatchlistId: string | null;
  /** Chart drawings (Drawing Tools Spec §7.5). */
  drawings: DrawingsData;
}

/** A workspace as stored in IndexedDB. */
export interface WorkspaceRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  snapshot: WorkspaceSnapshot;
}

/** A watchlist as stored in IndexedDB. `order` keeps the user's list order. */
export interface WatchlistRecord {
  id: string;
  name: string;
  instrumentIds: string[];
  order: number;
}
