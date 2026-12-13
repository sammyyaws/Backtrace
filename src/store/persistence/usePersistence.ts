"use client";

import { useAppStore } from "../hooks";
import { getWorkspaceService } from "./WorkspaceService";

/** Workspace actions (create, switch, rename, remove, flush) for components. */
export function useWorkspaceService() {
  return getWorkspaceService(useAppStore());
}
