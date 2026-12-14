import type { AppearanceState } from "@/lib/appearance";
import type { DrawingsData } from "@/lib/drawing/sanitize";
import type { IndicatorsData } from "@/lib/indicators";
import type { PriceActionSettings } from "@/lib/priceaction/display";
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
  /** Price action display settings (Price Action SRS §18.5). */
  priceAction: PriceActionSettings;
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
