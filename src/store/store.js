import { configureStore } from "@reduxjs/toolkit";
import { setupListeners } from "@reduxjs/toolkit/query";
import chartReducer from "./slices/chartSlice";
import { marketApi } from "./api/marketApi";

// A new store per request (Next.js App Router recommendation),
// created once on the client inside StoreProvider.
export const makeStore = () => {
  const store = configureStore({
    reducer: {
      chart: chartReducer,
      [marketApi.reducerPath]: marketApi.reducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware().concat(marketApi.middleware),
  });

  // refetchOnFocus / refetchOnReconnect support
  setupListeners(store.dispatch);
  return store;
};
