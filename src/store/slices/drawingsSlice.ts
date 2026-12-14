import { createSlice, current, nanoid, type PayloadAction } from "@reduxjs/toolkit";
import type { Anchor, Drawing, DrawingStyle } from "@/lib/drawing/types";
import { DRAWING_LIMIT, EMPTY_DRAWINGS, type DrawingsData } from "@/lib/drawing/sanitize";
import { workspaceApplied } from "../actions";

/**
 * Drawings of the open workspace (Drawing Tools Spec §7.5, §8) with undo/redo.
 *
 * History is snapshot based: before each user action the current `{byId, order}` is pushed on
 * `past`. Immer shares unchanged drawings between snapshots, so this is cheap. Dragging uses
 * begin/endTransaction so one drag = one undo step instead of hundreds.
 */

export interface HistoryEntry extends DrawingsData {
  label: string;
}

export interface DrawingsState extends DrawingsData {
  selectedIds: string[];
  /** Copied drawings (not persisted). */
  clipboard: Drawing[];
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** Open drag/edit transaction: the state to restore on undo. */
  txn: HistoryEntry | null;
  /** Temporarily hide every drawing (a view setting, not part of history). */
  hideAll: boolean;
  /** Key of the last coalesced edit, so a slider drag becomes one undo step. */
  lastKey: string | null;
  /**
   * Time (ms) a new drawing, paste or duplicate was last refused because the workspace is at the
   * drawing limit. The limit notice uses it to explain why nothing appeared. Not saved.
   */
  limitHitAt: number | null;
}

const HISTORY_LIMIT = 200;

const initialState: DrawingsState = {
  ...EMPTY_DRAWINGS,
  selectedIds: [],
  clipboard: [],
  past: [],
  future: [],
  txn: null,
  hideAll: false,
  lastKey: null,
  limitHitAt: null,
};

/** Would adding `n` drawings go over the per-workspace limit? Records the refusal if so. */
function overLimit(state: S, n: number): boolean {
  if (state.order.length + n <= DRAWING_LIMIT) return false;
  state.limitHitAt = Date.now();
  return true;
}

type S = DrawingsState;

/** Remember the state before a change so it can be undone. */
function record(state: S, label: string, key: string | null = null) {
  if (state.txn) return; // an open transaction records once, at the end
  if (key && state.lastKey === key) return; // same ongoing edit
  // `current` freezes the pre-change state; pushing the live draft would let later edits leak into history.
  state.past.push({ label, byId: current(state.byId), order: current(state.order) });
  if (state.past.length > HISTORY_LIMIT) state.past.shift();
  state.future = [];
  state.lastKey = key;
}

/** Drop selected ids that no longer exist. */
const pruneSelection = (state: S) => {
  state.selectedIds = state.selectedIds.filter((id) => state.byId[id]);
};

/** Ids of the drawings plus everything that shares a group with them. */
export function expandGroups(data: DrawingsData, ids: string[]): string[] {
  const groups = new Set(ids.map((id) => data.byId[id]?.groupId).filter(Boolean));
  if (groups.size === 0) return ids;
  const out = new Set(ids);
  for (const id of data.order) if (groups.has(data.byId[id].groupId)) out.add(id);
  return [...out];
}

export interface DrawingPatch {
  anchors?: Anchor[];
  style?: Partial<DrawingStyle>;
  props?: Record<string, unknown>;
  name?: string;
  visible?: boolean;
  locked?: boolean;
}

const drawingsSlice = createSlice({
  name: "drawings",
  initialState,
  reducers: {
    addDrawing(state, action: PayloadAction<Drawing>) {
      const d = action.payload;
      if (overLimit(state, 1)) return;
      record(state, `Add ${d.name}`);
      state.byId[d.id] = d;
      state.order.push(d.id);
      state.selectedIds = [d.id];
    },

    /** Edit one drawing. Pass `coalesce` for continuous edits (colour slider) to merge them into one undo step. */
    updateDrawing(state, action: PayloadAction<{ id: string; patch: DrawingPatch; label?: string; coalesce?: string }>) {
      const { id, patch, label, coalesce } = action.payload;
      const d = state.byId[id];
      if (!d) return;
      record(state, label ?? `Edit ${d.name}`, coalesce ? `${id}:${coalesce}` : null);
      if (patch.anchors) d.anchors = patch.anchors;
      if (patch.style) d.style = { ...d.style, ...patch.style };
      if (patch.props) d.props = { ...d.props, ...patch.props };
      if (patch.name !== undefined) d.name = patch.name.slice(0, 100);
      if (patch.visible !== undefined) d.visible = patch.visible;
      if (patch.locked !== undefined) d.locked = patch.locked;
      d.updatedAt = Date.now();
    },

    /** Same edit on several drawings as ONE undo step (e.g. recolour a selection). */
    updateDrawings(state, action: PayloadAction<{ ids: string[]; patch: DrawingPatch; label: string; coalesce?: string }>) {
      const { ids, patch, label, coalesce } = action.payload;
      const targets = ids.filter((id) => state.byId[id]);
      if (targets.length === 0) return;
      record(state, label, coalesce ? `${targets.join(",")}:${coalesce}` : null);
      for (const id of targets) {
        const d = state.byId[id];
        if (patch.style) d.style = { ...d.style, ...patch.style };
        if (patch.props) d.props = { ...d.props, ...patch.props };
        if (patch.visible !== undefined) d.visible = patch.visible;
        if (patch.locked !== undefined) d.locked = patch.locked;
        d.updatedAt = Date.now();
      }
    },

    /** Move several drawings at once (anchors given per id). One undo step. */
    setAnchors(state, action: PayloadAction<{ anchors: Record<string, Anchor[]>; label: string }>) {
      const ids = Object.keys(action.payload.anchors).filter((id) => state.byId[id]);
      if (ids.length === 0) return;
      record(state, action.payload.label);
      for (const id of ids) {
        state.byId[id].anchors = action.payload.anchors[id];
        state.byId[id].updatedAt = Date.now();
      }
    },

    beginTransaction(state, action: PayloadAction<string>) {
      if (state.txn) return;
      state.txn = { label: action.payload, byId: current(state.byId), order: current(state.order) };
      state.lastKey = null;
    },
    endTransaction(state) {
      // Read the plain stored snapshot (not an immer draft of it) so identity comparison works.
      const txn = state.txn ? current(state.txn) : null;
      state.txn = null;
      if (!txn) return;
      // Keep the undo step only if something actually changed.
      if (txn.byId !== current(state.byId) || txn.order !== current(state.order)) {
        state.past.push(txn);
        if (state.past.length > HISTORY_LIMIT) state.past.shift();
        state.future = [];
      }
    },

    removeDrawings(state, action: PayloadAction<string[]>) {
      const ids = expandGroups(state, action.payload).filter((id) => state.byId[id] && !state.byId[id].locked);
      if (ids.length === 0) return;
      record(state, ids.length === 1 ? `Delete ${state.byId[ids[0]].name}` : `Delete ${ids.length} drawings`);
      const gone = new Set(ids);
      for (const id of ids) delete state.byId[id];
      state.order = state.order.filter((id) => !gone.has(id));
      pruneSelection(state);
    },

    /** Delete all drawings of one instrument (Remove all drawings). Locked ones stay. */
    clearInstrument(state, action: PayloadAction<string>) {
      const ids = state.order.filter((id) => state.byId[id].instrumentId === action.payload && !state.byId[id].locked);
      if (ids.length === 0) return;
      record(state, "Remove all drawings");
      const gone = new Set(ids);
      for (const id of ids) delete state.byId[id];
      state.order = state.order.filter((id) => !gone.has(id));
      pruneSelection(state);
    },

    setSelection(state, action: PayloadAction<string[]>) {
      state.selectedIds = expandGroups(state, action.payload).filter((id) => state.byId[id]);
    },
    toggleSelection(state, action: PayloadAction<string>) {
      const ids = expandGroups(state, [action.payload]);
      const on = ids.every((id) => state.selectedIds.includes(id));
      state.selectedIds = on ? state.selectedIds.filter((id) => !ids.includes(id)) : [...new Set([...state.selectedIds, ...ids])];
    },
    selectAll(state, action: PayloadAction<string>) {
      state.selectedIds = state.order.filter((id) => state.byId[id].instrumentId === action.payload && state.byId[id].visible);
    },

    copySelection(state) {
      state.clipboard = state.selectedIds.map((id) => state.byId[id]).filter(Boolean).map((d) => ({ ...d }));
    },
    /** Paste the clipboard onto `instrumentId`, shifted by dTime/dPrice so copies don't hide the originals. */
    paste(state, action: PayloadAction<{ instrumentId: string; dTime: number; dPrice: number }>) {
      if (state.clipboard.length === 0) return;
      // All or nothing: a half-pasted group would be confusing.
      if (overLimit(state, state.clipboard.length)) return;
      record(state, "Paste");
      const groupMap = new Map<string, string>();
      const created: string[] = [];
      const now = Date.now();
      for (const src of state.clipboard) {
        const id = nanoid();
        let groupId = src.groupId;
        if (groupId) {
          if (!groupMap.has(groupId)) groupMap.set(groupId, nanoid());
          groupId = groupMap.get(groupId);
        }
        state.byId[id] = {
          ...src, id, groupId, instrumentId: action.payload.instrumentId, locked: false,
          anchors: src.anchors.map((a) => ({ time: a.time + action.payload.dTime, price: a.price + action.payload.dPrice })),
          createdAt: now, updatedAt: now,
        };
        state.order.push(id);
        created.push(id);
      }
      state.selectedIds = created;
    },
    duplicateSelection(state, action: PayloadAction<{ dTime: number; dPrice: number }>) {
      const sources = state.selectedIds.map((id) => state.byId[id]).filter(Boolean);
      if (sources.length === 0) return;
      if (overLimit(state, sources.length)) return;
      record(state, "Duplicate");
      const groupMap = new Map<string, string>();
      const created: string[] = [];
      const now = Date.now();
      for (const src of sources) {
        const id = nanoid();
        let groupId = src.groupId;
        if (groupId) {
          if (!groupMap.has(groupId)) groupMap.set(groupId, nanoid());
          groupId = groupMap.get(groupId);
        }
        state.byId[id] = {
          ...src, id, groupId, locked: false,
          anchors: src.anchors.map((a) => ({ time: a.time + action.payload.dTime, price: a.price + action.payload.dPrice })),
          createdAt: now, updatedAt: now,
        };
        state.order.push(id);
        created.push(id);
      }
      state.selectedIds = created;
    },

    groupSelection(state) {
      const ids = state.selectedIds.filter((id) => state.byId[id]);
      if (ids.length < 2) return;
      record(state, "Group");
      const groupId = nanoid();
      for (const id of ids) state.byId[id].groupId = groupId;
    },
    ungroupSelection(state) {
      const ids = state.selectedIds.filter((id) => state.byId[id]?.groupId);
      if (ids.length === 0) return;
      record(state, "Ungroup");
      for (const id of ids) delete state.byId[id].groupId;
    },

    /** Change drawing order (z-index). */
    reorder(state, action: PayloadAction<{ ids: string[]; to: "front" | "back" | "forward" | "backward" }>) {
      const ids = new Set(action.payload.ids.filter((id) => state.byId[id]));
      if (ids.size === 0) return;
      record(state, "Reorder");
      const moving = state.order.filter((id) => ids.has(id));
      const rest = state.order.filter((id) => !ids.has(id));
      if (action.payload.to === "front") state.order = [...rest, ...moving];
      else if (action.payload.to === "back") state.order = [...moving, ...rest];
      else {
        const next = [...state.order];
        const step = action.payload.to === "forward" ? 1 : -1;
        const indices = next.map((id, i) => (ids.has(id) ? i : -1)).filter((i) => i >= 0);
        for (const i of step === 1 ? indices.reverse() : indices) {
          const j = i + step;
          if (j < 0 || j >= next.length || ids.has(next[j])) continue;
          [next[i], next[j]] = [next[j], next[i]];
        }
        state.order = next;
      }
    },

    setHideAll(state, action: PayloadAction<boolean>) {
      state.hideAll = action.payload;
    },

    undo(state) {
      const prev = state.past.pop();
      if (!prev) return;
      state.future.push({ label: prev.label, byId: current(state.byId), order: current(state.order) });
      state.byId = prev.byId;
      state.order = prev.order;
      state.lastKey = null;
      pruneSelection(state);
    },
    redo(state) {
      const next = state.future.pop();
      if (!next) return;
      state.past.push({ label: next.label, byId: current(state.byId), order: current(state.order) });
      state.byId = next.byId;
      state.order = next.order;
      state.lastKey = null;
      pruneSelection(state);
    },
  },
  extraReducers: (builder) => {
    // Loading or switching a workspace replaces the drawings and starts a fresh history.
    builder.addCase(workspaceApplied, (state, action) => ({
      ...initialState,
      ...action.payload.drawings,
      clipboard: state.clipboard,
      hideAll: state.hideAll,
    }));
  },
});

export const {
  addDrawing, updateDrawing, updateDrawings, setAnchors, beginTransaction, endTransaction, removeDrawings, clearInstrument,
  setSelection, toggleSelection, selectAll, copySelection, paste, duplicateSelection, groupSelection, ungroupSelection,
  reorder, setHideAll, undo, redo,
} = drawingsSlice.actions;
export default drawingsSlice.reducer;
