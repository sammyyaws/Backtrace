import type { CalcStats } from "@/lib/indicators";

/**
 * Indicator Engine — tiny external store between the chart adapter and React (legends, panel,
 * settings diagnostics). Kept outside Redux on purpose: crosshair moves and calculation timings
 * change many times a second and must not re-render the whole app (Indicator SRS §17-4).
 *
 * React reads it with useSyncExternalStore; only the legend components subscribe.
 */

export type InstanceState = "ok" | "warmup" | "empty" | "loading" | "error" | "unavailable";

/** Health of one indicator instance, shown in legends, the panel and the settings dialog. */
export interface InstanceStatus {
  state: InstanceState;
  /** One-line explanation for anything other than "ok". */
  message?: string;
  /** Error stack (diagnostics only). */
  detail?: string;
  /** Last calculation: mode, first recalculated bar, bars processed, time taken. */
  calc?: CalcStats;
  /** Bars in the dataset. */
  bars: number;
  /** Bars the indicator needs before its first full value. */
  warmupBars: number;
  /** First bar with a value (main output), -1 if none. */
  firstValid: number;
  checkpoints: number;
  seriesCount: number;
  /** Bar index where the last error happened (-1 = during setup). */
  errorAtBar?: number;
}

/** Where a pane is inside the chart container, for positioning its legend. */
export interface PaneLayout {
  paneId: string;
  index: number;
  top: number;
  height: number;
}

export interface ViewSnapshot {
  /** Logical index under the crosshair, or null (legends then show the latest bar). */
  crosshair: number | null;
  /** Logical index of the newest bar. */
  lastIndex: number;
  layout: PaneLayout[];
  status: Record<string, InstanceStatus>;
  /** Changes whenever values may have changed (new data or settings). */
  dataVersion: number;
}

export class IndicatorViewStore {
  private snap: ViewSnapshot = { crosshair: null, lastIndex: -1, layout: [], status: {}, dataVersion: 0 };
  private listeners = new Set<() => void>();
  private frame = 0;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.snap;

  /** Merge a change and notify on the next animation frame (crosshair moves are coalesced). */
  set(patch: Partial<ViewSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    if (this.frame) return;
    const emit = () => {
      this.frame = 0;
      for (const l of this.listeners) l();
    };
    if (typeof requestAnimationFrame === "function") this.frame = requestAnimationFrame(emit);
    else emit();
  }
}

/**
 * The one view store for the chart on screen. The chart adapter writes to it; the legends, the
 * Indicators panel and the settings dialog read from it (they live in different parts of the page).
 */
export const indicatorView = new IndicatorViewStore();
