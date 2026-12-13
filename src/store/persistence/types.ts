import type { AppearanceState } from "@/lib/appearance";
import type { ChartState } from "../slices/chartSlice";

/**
 * What a workspace remembers (SRS §3.7). Drawings and indicators will be added
 * here in Phase 2; sanitizeSnapshot fills in anything missing from older saves.
 */
export interface WorkspaceSnapshot {
  chart: ChartState;
  appearance: AppearanceState;
  activeWatchlistId: string | null;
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
