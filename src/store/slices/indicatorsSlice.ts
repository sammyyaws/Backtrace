import { createSlice, current, nanoid, type PayloadAction } from "@reduxjs/toolkit";
import {
  DEFAULT_PANE_SIZE,
  EMPTY_INDICATORS,
  MAIN_PANE,
  canPlaceIn,
  defaultParams,
  defaultStyles,
  getIndicator,
  newInstance,
  sanitizeParams,
  sanitizeStyles,
  type IndicatorStyles,
  type IndicatorsData,
  type Params,
} from "@/lib/indicators";
import { workspaceApplied } from "../actions";

/**
 * Indicator Engine — management layer state (Indicator Engine SRS §4, §7, §8, §25 layer 2).
 *
 * Which indicators are on the chart, their params, styles, visibility and panes. Saved with the
 * workspace. Contains no maths: the chart adapter turns this state into calculators and series.
 *
 * Rules enforced here (so every UI path behaves the same):
 *   - Locked indicators can't be edited, reset, moved or removed. Showing/hiding still works.
 *   - Indicators only go into compatible panes (canPlaceIn).
 *   - A pane with no indicators left is removed (SRS §7.3 "remove panes when empty").
 */

export type IndicatorsState = IndicatorsData;

const initialState: IndicatorsState = EMPTY_INDICATORS;

/** Remove panes that no indicator uses any more. */
function dropEmptyPanes(state: IndicatorsState): void {
  const used = new Set(state.order.map((id) => state.byId[id]?.paneId));
  state.panes = state.panes.filter((p) => used.has(p.id));
}

/** Create a pane right after `afterPaneId` (or at the bottom) and return its id. */
function insertPane(state: IndicatorsState, afterPaneId?: string): string {
  const id = `pane-${nanoid(8)}`;
  const pane = { id, size: DEFAULT_PANE_SIZE, collapsed: false, visible: true };
  const at = afterPaneId ? state.panes.findIndex((p) => p.id === afterPaneId) : -1;
  if (at >= 0) state.panes.splice(at + 1, 0, pane);
  else state.panes.push(pane);
  return id;
}

/** The instance, if it exists and isn't locked. */
const editable = (state: IndicatorsState, id: string) => {
  const inst = state.byId[id];
  return inst && !inst.locked ? inst : undefined;
};

const indicatorsSlice = createSlice({
  name: "indicators",
  initialState,
  reducers: {
    /** Add an indicator in its default place: overlays on the price chart, others in a new pane. */
    addIndicator: {
      reducer(state, action: PayloadAction<{ id: string; type: string; at: number }>) {
        const def = getIndicator(action.payload.type);
        if (!def) return;
        const paneId = def.placement.default === "overlay" ? MAIN_PANE : insertPane(state);
        state.byId[action.payload.id] = newInstance(def, action.payload.id, paneId, action.payload.at);
        state.order.push(action.payload.id);
      },
      prepare: (type: string) => ({ payload: { id: nanoid(10), type, at: Date.now() } }),
    },

    removeIndicator(state, action: PayloadAction<string>) {
      if (!editable(state, action.payload)) return;
      delete state.byId[action.payload];
      state.order = state.order.filter((id) => id !== action.payload);
      dropEmptyPanes(state);
    },

    /** Another instance with the same settings (SRS §8 Duplicate), right after the original. */
    duplicateIndicator: {
      reducer(state, action: PayloadAction<{ id: string; newId: string; at: number }>) {
        const src = state.byId[action.payload.id];
        if (!src) return;
        const def = getIndicator(src.type);
        // Pane indicators get their own pane under the original; overlays stay in their pane.
        const paneId = src.paneId === MAIN_PANE || !def ? src.paneId : insertPane(state, src.paneId);
        // current(): a plain copy of the Immer draft (drafts themselves can't be cloned).
        state.byId[action.payload.newId] = { ...structuredClone(current(src)), id: action.payload.newId, paneId, locked: false, createdAt: action.payload.at, updatedAt: action.payload.at };
        state.order.splice(state.order.indexOf(src.id) + 1, 0, action.payload.newId);
      },
      prepare: (id: string) => ({ payload: { id, newId: nanoid(10), at: Date.now() } }),
    },

    /** Save settings from the settings dialog. Values are re-validated so bad input can't get in. */
    updateIndicator(state, action: PayloadAction<{ id: string; params?: Params; styles?: IndicatorStyles; name?: string | null }>) {
      const inst = editable(state, action.payload.id);
      const def = inst && getIndicator(inst.type);
      if (!inst || !def) return;
      const { params, styles, name } = action.payload;
      if (params) inst.params = sanitizeParams(def, params).params;
      if (styles) inst.styles = sanitizeStyles(def, styles);
      if (name !== undefined) inst.name = name && name.trim() ? name.trim().slice(0, 60) : null;
      inst.updatedAt = Date.now();
    },

    setIndicatorVisible(state, action: PayloadAction<{ id: string; visible: boolean }>) {
      const inst = state.byId[action.payload.id];
      if (inst) inst.visible = action.payload.visible;
    },

    setIndicatorLocked(state, action: PayloadAction<{ id: string; locked: boolean }>) {
      const inst = state.byId[action.payload.id];
      if (inst) inst.locked = action.payload.locked;
    },

    /** Restore default params and styles (SRS §8 Reset). */
    resetIndicator(state, action: PayloadAction<string>) {
      const inst = editable(state, action.payload);
      const def = inst && getIndicator(inst.type);
      if (!inst || !def) return;
      inst.params = defaultParams(def);
      inst.styles = defaultStyles(def);
      inst.updatedAt = Date.now();
    },

    /** Move to another pane: MAIN_PANE, an existing pane id, or "new" (SRS §8 Move). */
    moveIndicator(state, action: PayloadAction<{ id: string; target: string }>) {
      const inst = editable(state, action.payload.id);
      const def = inst && getIndicator(inst.type);
      if (!inst || !def) return;
      const { target } = action.payload;
      if (target === "new") {
        if (!def.placement.allowed.includes("pane")) return;
        inst.paneId = insertPane(state, inst.paneId === MAIN_PANE ? undefined : inst.paneId);
      } else {
        if (!canPlaceIn(state, inst, target)) return;
        inst.paneId = target;
      }
      inst.updatedAt = Date.now();
      dropEmptyPanes(state);
    },

    /** Move an indicator up or down in the display order (within its pane). */
    reorderIndicator(state, action: PayloadAction<{ id: string; dir: -1 | 1 }>) {
      const inst = state.byId[action.payload.id];
      if (!inst) return;
      const samePane = state.order.filter((id) => state.byId[id]?.paneId === inst.paneId);
      const at = samePane.indexOf(inst.id);
      const other = samePane[at + action.payload.dir];
      if (!other) return;
      const i = state.order.indexOf(inst.id), j = state.order.indexOf(other);
      [state.order[i], state.order[j]] = [state.order[j], state.order[i]];
    },

    /** Move a whole pane up or down (the main price pane always stays on top). */
    movePane(state, action: PayloadAction<{ paneId: string; dir: -1 | 1 }>) {
      const i = state.panes.findIndex((p) => p.id === action.payload.paneId);
      const j = i + action.payload.dir;
      if (i < 0 || j < 0 || j >= state.panes.length) return;
      [state.panes[i], state.panes[j]] = [state.panes[j], state.panes[i]];
    },

    setPaneCollapsed(state, action: PayloadAction<{ paneId: string; collapsed: boolean }>) {
      const pane = state.panes.find((p) => p.id === action.payload.paneId);
      if (pane) pane.collapsed = action.payload.collapsed;
    },

    setPaneVisible(state, action: PayloadAction<{ paneId: string; visible: boolean }>) {
      const pane = state.panes.find((p) => p.id === action.payload.paneId);
      if (pane) pane.visible = action.payload.visible;
    },

    /** Heights after the user drags a pane separator (relative sizes, SRS §7.3 resize). */
    setPaneSizes(state, action: PayloadAction<{ mainSize: number; sizes: Record<string, number> }>) {
      const ok = (v: number) => Number.isFinite(v) && v > 0.01 && v < 100;
      if (ok(action.payload.mainSize)) state.mainSize = action.payload.mainSize;
      for (const p of state.panes) {
        const s = action.payload.sizes[p.id];
        if (s !== undefined && ok(s) && !p.collapsed) p.size = s;
      }
    },

    /** Remove every unlocked indicator in a pane (the pane's close button). */
    closePane(state, action: PayloadAction<string>) {
      const ids = state.order.filter((id) => state.byId[id]?.paneId === action.payload && !state.byId[id].locked);
      for (const id of ids) delete state.byId[id];
      state.order = state.order.filter((id) => !ids.includes(id));
      dropEmptyPanes(state);
    },
  },
  extraReducers: (builder) => {
    // Loading or switching a workspace replaces its indicators (already sanitised by snapshot.ts).
    builder.addCase(workspaceApplied, (_state, action) => action.payload.indicators);
  },
});

export const {
  addIndicator, removeIndicator, duplicateIndicator, updateIndicator, setIndicatorVisible, setIndicatorLocked, resetIndicator,
  moveIndicator, reorderIndicator, movePane, setPaneCollapsed, setPaneVisible, setPaneSizes, closePane,
} = indicatorsSlice.actions;
export default indicatorsSlice.reducer;
