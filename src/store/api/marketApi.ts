import { createApi, fakeBaseQuery } from "@reduxjs/toolkit/query/react";
import { loadCandles, loadQuotes, type LoadCandlesArgs } from "@/lib/market/service";
import type { Candle, Quote } from "@/lib/market/types";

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
    /** 24h quotes for a list of instrument ids; pass a sorted list so equal lists share one cache entry. */
    getQuotes: builder.query<Record<string, Quote>, string[]>({
      async queryFn(instrumentIds) {
        try {
          return { data: await loadQuotes(instrumentIds) };
        } catch (err) {
          return { error: err instanceof Error ? err.message : "Failed to load prices" };
        }
      },
    }),
  }),
});

export const { useGetCandlesQuery, useGetQuotesQuery } = marketApi;
