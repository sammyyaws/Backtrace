import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

const baseUrl =
  process.env.NEXT_PUBLIC_MARKET_API_URL || "https://api.binance.com/api/v3/";

// RTK Query service for market data.
// Klines are mapped into the shape lightweight-charts expects:
// { time (UTC seconds), open, high, low, close, volume }
export const marketApi = createApi({
  reducerPath: "marketApi",
  baseQuery: fetchBaseQuery({ baseUrl }),
  endpoints: (builder) => ({
    getCandles: builder.query({
      query: ({ symbol, interval, limit = 500 }) => ({
        url: "klines",
        params: { symbol, interval, limit },
      }),
      transformResponse: (rows) =>
        rows.map(([openTime, open, high, low, close, volume]) => ({
          time: Math.floor(openTime / 1000),
          open: Number(open),
          high: Number(high),
          low: Number(low),
          close: Number(close),
          volume: Number(volume),
        })),
    }),
  }),
});

export const { useGetCandlesQuery } = marketApi;
