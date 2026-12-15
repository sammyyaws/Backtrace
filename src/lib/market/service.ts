import { aggregateCandles } from "./aggregate";
import { getInstrument } from "./instruments";
import { getProvider } from "./providers";
import { backendCandles, backendQuotes } from "./providers/backend";
import { marketSource } from "./source";
import { planTimeframe, timeframeSeconds, type Timeframe } from "./timeframes";
import type { Candle, Quote } from "./types";
import { validateCandles } from "./validate";

export interface LoadCandlesArgs {
  instrumentId: string;
  timeframe: Timeframe;
  limit?: number;
}

/** Whether a timeframe can be served for an instrument (natively or by aggregation). */
export function isTimeframeSupported(instrumentId: string, timeframe: Timeframe): boolean {
  const instrument = getInstrument(instrumentId);
  const provider = instrument && getProvider(instrument.provider);
  return !!provider && planTimeframe(timeframe, provider.nativeTimeframes) !== null;
}

/**
 * Load validated candles for an instrument and timeframe: from the Django Data Engine when it is running
 * (it stores history and aggregates timeframes itself), otherwise straight from the provider, aggregating
 * from a smaller native timeframe when the provider doesn't serve it directly.
 */
// 1000 bars (the provider maximum) gives indicators enough history to warm up (Indicator SRS §13).
export async function loadCandles({ instrumentId, timeframe, limit = 1000 }: LoadCandlesArgs): Promise<Candle[]> {
  const instrument = getInstrument(instrumentId);
  if (!instrument) throw new Error(`Unknown instrument ${instrumentId}`);
  if (instrument.status !== "active") throw new Error(`${instrument.symbol}: no data provider configured yet`);

  if ((await marketSource()) === "backend") {
    const { candles } = await backendCandles(instrumentId, timeframe, limit);
    return validateCandles(candles).candles;
  }

  const provider = getProvider(instrument.provider);
  if (!provider) throw new Error(`No provider for ${instrument.symbol}`);

  const plan = planTimeframe(timeframe, provider.nativeTimeframes);
  if (!plan) throw new Error(`${timeframe} is not available for ${instrument.symbol}`);

  const raw = await provider.getCandles({
    providerSymbol: instrument.providerSymbol,
    timeframe: plan.source,
    limit: Math.min(provider.maxLimit, limit * plan.factor),
  });

  const { candles } = validateCandles(raw);
  if (plan.factor === 1) return candles;
  return aggregateCandles(candles, timeframeSeconds(timeframe)!);
}

/**
 * Latest 24h quotes for a set of instruments. Instruments without a provider or
 * data are simply absent from the result: the UI shows "no data" rather than a made-up price.
 */
export async function loadQuotes(instrumentIds: string[]): Promise<Record<string, Quote>> {
  if ((await marketSource()) === "backend") {
    const active = instrumentIds.filter((id) => getInstrument(id)?.status === "active");
    return backendQuotes(active);
  }
  const byProvider = new Map<string, { instrumentId: string; providerSymbol: string }[]>();
  for (const id of instrumentIds) {
    const instrument = getInstrument(id);
    if (!instrument || instrument.status !== "active") continue;
    const group = byProvider.get(instrument.provider) ?? [];
    group.push({ instrumentId: id, providerSymbol: instrument.providerSymbol });
    byProvider.set(instrument.provider, group);
  }

  const result: Record<string, Quote> = {};
  await Promise.all(
    [...byProvider].map(async ([providerId, members]) => {
      const provider = getProvider(providerId as never);
      if (!provider?.getQuotes) return;
      const quotes = await provider.getQuotes(members.map((m) => m.providerSymbol));
      for (const { instrumentId, providerSymbol } of members) {
        const q = quotes.get(providerSymbol);
        if (q) result[instrumentId] = { instrumentId, ...q };
      }
    }),
  );
  return result;
}
