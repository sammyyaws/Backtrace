"use client";

import { useSyncExternalStore } from "react";
import { indicatorView, type InstanceStatus, type ViewSnapshot } from "@/components/chart/indicators/viewStore";

/** Live indicator view (crosshair, pane layout, statuses) from the chart adapter. */
export function useIndicatorView(): ViewSnapshot {
  return useSyncExternalStore(indicatorView.subscribe, indicatorView.getSnapshot, indicatorView.getSnapshot);
}

/** Status of one indicator instance (ok / warming up / error...). */
export function useIndicatorStatus(id: string | null): InstanceStatus | undefined {
  const view = useIndicatorView();
  return id ? view.status[id] : undefined;
}
