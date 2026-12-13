import { createSlice, type PayloadAction } from "@reduxjs/toolkit";

/** Workspace list entry (SRS §3.7). The saved content lives in IndexedDB, not here. */
export interface WorkspaceMeta {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface WorkspaceState {
  items: WorkspaceMeta[];
  activeId: string | null;
  /** loading: reading storage. ready: restored. unavailable: storage failed, the app runs without saving. */
  status: "loading" | "ready" | "unavailable";
  saveState: "saved" | "saving" | "error";
}

const initialState: WorkspaceState = { items: [], activeId: null, status: "loading", saveState: "saved" };

const workspaceSlice = createSlice({
  name: "workspace",
  initialState,
  reducers: {
    workspacesLoaded(state, action: PayloadAction<{ items: WorkspaceMeta[]; activeId: string }>) {
      state.items = action.payload.items;
      state.activeId = action.payload.activeId;
      state.status = "ready";
    },
    persistenceUnavailable(state) {
      state.status = "unavailable";
    },
    workspaceCreated(state, action: PayloadAction<WorkspaceMeta>) {
      state.items.push(action.payload);
    },
    workspaceActivated(state, action: PayloadAction<string>) {
      state.activeId = action.payload;
    },
    workspaceRenamed(state, action: PayloadAction<{ id: string; name: string }>) {
      const w = state.items.find((i) => i.id === action.payload.id);
      if (w) w.name = action.payload.name;
    },
    workspaceRemoved(state, action: PayloadAction<string>) {
      state.items = state.items.filter((i) => i.id !== action.payload);
    },
    workspaceSaved(state, action: PayloadAction<{ id: string; updatedAt: number }>) {
      const w = state.items.find((i) => i.id === action.payload.id);
      if (w) w.updatedAt = action.payload.updatedAt;
      state.saveState = "saved";
    },
    setSaveState(state, action: PayloadAction<WorkspaceState["saveState"]>) {
      state.saveState = action.payload;
    },
  },
});

export const {
  workspacesLoaded,
  persistenceUnavailable,
  workspaceCreated,
  workspaceActivated,
  workspaceRenamed,
  workspaceRemoved,
  workspaceSaved,
  setSaveState,
} = workspaceSlice.actions;
export default workspaceSlice.reducer;
