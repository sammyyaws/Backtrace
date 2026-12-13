import { configureStore } from "@reduxjs/toolkit";
import { setupListeners } from "@reduxjs/toolkit/query";
import chartReducer from "./slices/chartSlice";
import uiReducer from "./slices/uiSlice";
import { marketApi } from "./api/marketApi";

/** One store per client (Next.js App Router pattern), created in StoreProvider. */
export const makeStore = () => {
  const store = configureStore({
    reducer: {
      chart: chartReducer,
      ui: uiReducer,
      [marketApi.reducerPath]: marketApi.reducer,
    },
    middleware: (getDefault) => getDefault().concat(marketApi.middleware),
  });
  setupListeners(store.dispatch);
  return store;
};

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];
