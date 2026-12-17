import { combineReducers, configureStore } from "@reduxjs/toolkit";
import { setupListeners } from "@reduxjs/toolkit/query";
import accountReducer from "./slices/accountSlice";
import appearanceReducer from "./slices/appearanceSlice";
import chartReducer from "./slices/chartSlice";
import drawingPrefsReducer from "./slices/drawingPrefsSlice";
import drawingsReducer from "./slices/drawingsSlice";
import indicatorPrefsReducer from "./slices/indicatorPrefsSlice";
import indicatorsReducer from "./slices/indicatorsSlice";
import replayReducer from "./slices/replaySlice";
import backtestReducer from "./slices/backtestSlice";
import toolsReducer from "./slices/toolsSlice";
import uiReducer from "./slices/uiSlice";
import watchlistReducer from "./slices/watchlistSlice";
import workspaceReducer from "./slices/workspaceSlice";
import { marketApi } from "./api/marketApi";

/**
 * Root reducer. To add a feature slice (watchlists, workspaces, drawings,
 * indicators...), create it in ./slices and register it here.
 * To add an API (e.g. the Django backend), create it in ./api and register
 * its reducer here and its middleware below.
 */
const rootReducer = combineReducers({
  replay: replayReducer,
  backtest: backtestReducer,
  account: accountReducer,
  chart: chartReducer,
  appearance: appearanceReducer,
  watchlists: watchlistReducer,
  workspace: workspaceReducer,
  drawings: drawingsReducer,
  drawingPrefs: drawingPrefsReducer,
  indicators: indicatorsReducer,
  indicatorPrefs: indicatorPrefsReducer,
  tools: toolsReducer,
  ui: uiReducer,
  [marketApi.reducerPath]: marketApi.reducer,
});

const apiMiddleware = [marketApi.middleware];

/** One store per client (Next.js App Router pattern), created in StoreProvider. */
export const makeStore = () => {
  const store = configureStore({
    reducer: rootReducer,
    middleware: (getDefault) => getDefault().concat(apiMiddleware),
  });
  setupListeners(store.dispatch);
  return store;
};

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<typeof rootReducer>;
export type AppDispatch = AppStore["dispatch"];
