"use client";

import { useAppStore } from "../hooks";
import { getCloudSync } from "./CloudSync";
import { getWorkspaceService } from "./WorkspaceService";

/** Workspace actions (create, switch, rename, remove, flush) for components. */
export function useWorkspaceService() {
  return getWorkspaceService(useAppStore());
}

/** Cloud sync (start, sync now, logout) for components. */
export function useCloudSync() {
  const store = useAppStore();
  return getCloudSync(store, getWorkspaceService(store));
}
