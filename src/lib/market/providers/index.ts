import type { ProviderId } from "../types";
import type { MarketDataProvider } from "./types";
import { binanceProvider } from "./binance";

const PROVIDERS: Partial<Record<ProviderId, MarketDataProvider>> = {
  binance: binanceProvider,
};

export function getProvider(id: ProviderId): MarketDataProvider | undefined {
  return PROVIDERS[id];
}

export type { MarketDataProvider, CandleRequest } from "./types";
