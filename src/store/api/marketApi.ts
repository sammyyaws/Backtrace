import { createApi, fakeBaseQuery } from "@reduxjs/toolkit/query/react";
import { loadCandles, type LoadCandlesArgs } from "@/lib/market/service";
import type { Candle } from "@/lib/market/types";

/**
 * RTK Query layer over the provider-independent market service.
 * When the Django API (SRS §8.7) is ready, only `loadCandles` changes.
 */
export const marketApi = createApi({
  reducerPath: "marketApi",
  baseQuery: fakeBaseQuery<string>(),
  endpoints: (builder) => ({
    getCandles: builder.query<Candle[], LoadCandlesArgs>({
      async queryFn(args) {
        try {
          return { data: await loadCandles(args) };
        } catch (err) {
          return { error: err instanceof Error ? err.message : "Failed to load candles" };
        }
      },
    }),
  }),
});

export const { useGetCandlesQuery } = marketApi;
