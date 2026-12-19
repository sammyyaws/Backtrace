import { createSlice, nanoid, type PayloadAction } from "@reduxjs/toolkit";
import { isWatchlistable, SEED_INSTRUMENTS } from "@/lib/market/instruments";
import { workspaceApplied } from "../actions";

/** A watchlist (SRS §3.5, §7.4): an ordered list of instrument ids. */
export interface Watchlist {
  id: string;
  name: string;
  instrumentIds: string[];
}

export interface WatchlistState {
  lists: Watchlist[];
  activeId: string;
}

export const DEFAULT_WATCHLIST_ID = "default";

const initialState: WatchlistState = {
  lists: [{ id: DEFAULT_WATCHLIST_ID, name: "Watchlist", instrumentIds: SEED_INSTRUMENTS.map((i) => i.id) }],
  activeId: DEFAULT_WATCHLIST_ID,
};

const find = (state: WatchlistState, id: string) => state.lists.find((l) => l.id === id);

const watchlistSlice = createSlice({
  name: "watchlists",
  initialState,
  reducers: {
    /** Replace everything with what was loaded from storage. */
    watchlistsLoaded(state, action: PayloadAction<WatchlistState>) {
      const { activeId } = action.payload;
      // Old placeholder symbols (no data, no provider) are dropped from saved lists.
      const lists = action.payload.lists.map((l) => ({ ...l, instrumentIds: l.instrumentIds.filter(isWatchlistable) }));
      if (lists.length === 0) return;
      state.lists = lists;
      state.activeId = lists.some((l) => l.id === activeId) ? activeId : lists[0].id;
    },
    createWatchlist: {
      reducer(state, action: PayloadAction<{ id: string; name: string }>) {
        const name = action.payload.name.trim();
        if (!name) return;
        state.lists.push({ id: action.payload.id, name, instrumentIds: [] });
        state.activeId = action.payload.id;
      },
      prepare: (name: string) => ({ payload: { id: nanoid(), name } }),
    },
    renameWatchlist(state, action: PayloadAction<{ id: string; name: string }>) {
      const list = find(state, action.payload.id);
      const name = action.payload.name.trim();
      if (list && name) list.name = name;
    },
    /** The last remaining list can't be deleted, so the sidebar is never without one. */
    deleteWatchlist(state, action: PayloadAction<string>) {
      if (state.lists.length <= 1) return;
      state.lists = state.lists.filter((l) => l.id !== action.payload);
      if (state.activeId === action.payload) state.activeId = state.lists[0].id;
    },
    setActiveWatchlist(state, action: PayloadAction<string>) {
      if (find(state, action.payload)) state.activeId = action.payload;
    },
    addToWatchlist(state, action: PayloadAction<{ listId: string; instrumentId: string }>) {
      const list = find(state, action.payload.listId);
      if (list && isWatchlistable(action.payload.instrumentId) && !list.instrumentIds.includes(action.payload.instrumentId)) {
        list.instrumentIds.push(action.payload.instrumentId);
      }
    },
    removeFromWatchlist(state, action: PayloadAction<{ listId: string; instrumentId: string }>) {
      const list = find(state, action.payload.listId);
      if (list) list.instrumentIds = list.instrumentIds.filter((id) => id !== action.payload.instrumentId);
    },
    /** Move an instrument from one position to another within a list. */
    moveInWatchlist(state, action: PayloadAction<{ listId: string; from: number; to: number }>) {
      const list = find(state, action.payload.listId);
      const { from, to } = action.payload;
      if (!list || from === to || from < 0 || to < 0 || from >= list.instrumentIds.length || to >= list.instrumentIds.length) return;
      const [moved] = list.instrumentIds.splice(from, 1);
      list.instrumentIds.splice(to, 0, moved);
    },
  },
  extraReducers: (builder) => {
    builder.addCase(workspaceApplied, (state, action) => {
      const id = action.payload.activeWatchlistId;
      if (id && find(state, id)) state.activeId = id;
    });
  },
});

export const {
  watchlistsLoaded,
  createWatchlist,
  renameWatchlist,
  deleteWatchlist,
  setActiveWatchlist,
  addToWatchlist,
  removeFromWatchlist,
  moveInWatchlist,
} = watchlistSlice.actions;
export default watchlistSlice.reducer;
