import { createAction } from "@reduxjs/toolkit";
import type { WorkspaceSnapshot } from "./persistence/types";

/**
 * Dispatched when a saved workspace is loaded (startup or switching).
 * Slices that belong to a workspace listen to it with extraReducers, so
 * restoring never needs to know which slices exist.
 */
export const workspaceApplied = createAction<WorkspaceSnapshot>("workspace/applied");
