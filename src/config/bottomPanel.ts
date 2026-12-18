import type { ComponentType } from "react";
import BacktestingPanel from "@/components/backtesting/BacktestingPanel";
import JournalPanel from "@/components/journal/JournalPanel";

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
  // Bar replay itself is the Replay button in the top bar.
  { id: "backtesting", label: "Backtesting", phase: "Phase 4", component: BacktestingPanel, tall: true },
  { id: "journal", label: "Trading journal", phase: "Phase 5", component: JournalPanel },
  { id: "data", label: "Data", phase: "Phase 1" },
];
