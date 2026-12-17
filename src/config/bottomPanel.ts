import type { ComponentType } from "react";
import BacktestingPanel from "@/components/backtesting/BacktestingPanel";

/**
 * Bottom panel tabs (SRS §3.1.5). To add a tab, add an entry; give it a
 * `component` when the feature is built and it becomes selectable.
 */
export interface BottomPanelTab {
  id: string;
  label: string;
  phase: string;
  component?: ComponentType;
  /** Needs more room than the default strip (forms, lists). */
  tall?: boolean;
}

export const BOTTOM_PANEL_TABS: BottomPanelTab[] = [
  { id: "replay", label: "Replay", phase: "Phase 3" },
  { id: "backtesting", label: "Backtesting", phase: "Phase 4", component: BacktestingPanel, tall: true },
  { id: "journal", label: "Trading journal", phase: "Phase 5" },
  { id: "data", label: "Data", phase: "Phase 1" },
];
