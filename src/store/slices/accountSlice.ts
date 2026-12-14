import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { AuthUser } from "@/lib/auth/api";

/**
 * Who is logged in, and how cloud sync is doing. The data itself stays in the other slices;
 * CloudSync (store/persistence/CloudSync.ts) copies it to and from the account.
 *
 * status:
 *   checking  asking the API who is logged in (at startup)
 *   guest     nobody is logged in, or accounts aren't available: the app saves on this device only
 *   signedIn  `user` is set and sync runs
 *
 * sync (only meaningful when signedIn):
 *   syncing   talking to the server
 *   synced    everything on this device is in the account
 *   pending   local changes are waiting to be sent
 *   offline   the server can't be reached; changes are kept on the device and sent later
 *   error     the server refused a change (see syncError)
 */
export interface AccountState {
  status: "checking" | "guest" | "signedIn";
  user: AuthUser | null;
  sync: "syncing" | "synced" | "pending" | "offline" | "error";
  syncError: string | null;
  /** ms epoch of the last successful sync. */
  lastSyncedAt: number | null;
}

const initialState: AccountState = { status: "checking", user: null, sync: "synced", syncError: null, lastSyncedAt: null };

const accountSlice = createSlice({
  name: "account",
  initialState,
  reducers: {
    signedIn(state, action: PayloadAction<AuthUser>) {
      state.status = "signedIn";
      state.user = action.payload;
    },
    signedOut(state) {
      state.status = "guest";
      state.user = null;
      state.sync = "synced";
      state.syncError = null;
    },
    syncStateChanged(state, action: PayloadAction<{ sync: AccountState["sync"]; error?: string }>) {
      state.sync = action.payload.sync;
      state.syncError = action.payload.error ?? null;
      if (action.payload.sync === "synced") state.lastSyncedAt = Date.now();
    },
  },
});

export const { signedIn, signedOut, syncStateChanged } = accountSlice.actions;
export default accountSlice.reducer;
