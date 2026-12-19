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
  /** Unix seconds: load `limit` bars from here forward (bar replay from a date) instead of the latest. */
  start?: number;
  /** Unix seconds: the `limit` bars opening before this time (scrolling back to older history). */
  before?: number;
}

/**
 * Timeframes served natively by providers that only the backend talks to (no browser adapter).
 * Mirrors each backend adapter's `native` map; the rest are built from these by aggregation.
 */
const BACKEND_NATIVE: Partial<Record<string, readonly Timeframe[]>> = {
  // 1s bars are built from Deriv's ticks by the backend (5s/15s/30s from those).
  deriv: ["1s", "1m", "3m", "5m", "15m", "30m", "1H", "2H", "4H", "1D"],
  // Dukascopy's datafeed has day (1m), month (1H) and year (1D) files.
  dukascopy: ["1m", "1H", "1D"],
};

/** Whether a timeframe can be served for an instrument (natively or by aggregation). */
export function isTimeframeSupported(instrumentId: string, timeframe: Timeframe): boolean {
  const instrument = getInstrument(instrumentId);
  if (!instrument) return false;
  const native = getProvider(instrument.provider)?.nativeTimeframes ?? BACKEND_NATIVE[instrument.provider];
  return !!native && planTimeframe(timeframe, native) !== null;
}

/**
 * Load validated candles for an instrument and timeframe: from the Django Data Engine when it is running
 * (it stores history and aggregates timeframes itself), otherwise straight from the provider, aggregating
 * from a smaller native timeframe when the provider doesn't serve it directly.
 */
/** Bars per chart load: 5000 1m bars is about 3.5 days (the backend's MARKET_DATA_MAX_CANDLES). */
export const DEFAULT_CANDLE_LIMIT = 5000;

export async function loadCandles({ instrumentId, timeframe, limit = DEFAULT_CANDLE_LIMIT, start, before }: LoadCandlesArgs): Promise<Candle[]> {
  const instrument = getInstrument(instrumentId);
  if (!instrument) throw new Error(`Unknown instrument ${instrumentId}`);
  if (instrument.status !== "active") throw new Error(`${instrument.symbol}: no data provider configured yet`);

  if ((await marketSource()) === "backend") {
    const { candles } = await backendCandles(instrumentId, timeframe, limit, start, before);
    return validateCandles(candles).candles;
  }

  const provider = getProvider(instrument.provider);
  if (!provider) throw new Error(`No provider for ${instrument.symbol}`);

  const plan = planTimeframe(timeframe, provider.nativeTimeframes);
  if (!plan) throw new Error(`${timeframe} is not available for ${instrument.symbol}`);

  const sourceSeconds = timeframeSeconds(plan.source);
  const wanted = limit * plan.factor;
  let raw: Candle[];
  if (wanted <= provider.maxLimit || sourceSeconds === null) {
    raw = await provider.getCandles({
      providerSymbol: instrument.providerSymbol,
      timeframe: plan.source,
      limit: Math.min(provider.maxLimit, wanted),
      ...(start !== undefined && { start }),
      ...(before !== undefined && { end: before - 1 }),
    });
  } else {
    raw = await fetchPaged(provider, instrument.providerSymbol, plan.source, sourceSeconds, wanted, start, before);
  }
  if (before !== undefined) raw = raw.filter((c) => c.time < before);
  // From a start date: the oldest bars; otherwise the newest.
  const keep = (list: Candle[]) => (start !== undefined ? list.slice(0, limit) : list.slice(-limit));

  const { candles } = validateCandles(raw);
  if (plan.factor === 1) return keep(candles);
  const targetSeconds = timeframeSeconds(timeframe)!;
  // Drop source bars before the first full bucket, so the oldest bar isn't built from half its data.
  const first = candles[0];
  const from = first && first.time % targetSeconds !== 0 ? first.time - (first.time % targetSeconds) + targetSeconds : 0;
  return keep(
    aggregateCandles(
      candles.filter((c) => c.time >= from),
      targetSeconds,
    ),
  );
}

/** Most provider requests one chart load may make (30 × 1000 1s bars fills 1000 30s bars). */
export const MAX_PAGES = 30;
const CONCURRENCY = 6;

/**
 * Fetch more source bars than one request allows: consecutive time windows of `maxLimit` bars, newest
 * first, a few at a time. Windows are set by time, so seconds with no trades are simply absent.
 */
async function fetchPaged(
  provider: NonNullable<ReturnType<typeof getProvider>>,
  providerSymbol: string,
  source: Timeframe,
  step: number,
  wanted: number,
  /** Page forward from here (replay from a date) instead of back from the forming bar. */
  from?: number,
  /** Page back from just before this time instead of from the forming bar. */
  before?: number,
): Promise<Candle[]> {
  const span = provider.maxLimit * step;
  const latest = Math.floor(Date.now() / 1000 / step) * step; // the forming bar
  const anchor = before !== undefined ? Math.min(latest, Math.floor((before - 1) / step) * step) : latest;
  const first = from !== undefined ? Math.floor(from / step) * step : 0;
  const pages = Math.min(MAX_PAGES, Math.ceil(wanted / provider.maxLimit), from !== undefined ? Math.max(1, Math.ceil((anchor - first + step) / span)) : Infinity);
  const windows = Array.from({ length: pages }, (_, i) => {
    if (from !== undefined) {
      const start = first + i * span;
      return { start, end: Math.min(anchor, start + span - step) };
    }
    const end = anchor - i * span;
    return { start: end - span + step, end };
  });

  const results: Candle[][] = new Array(pages);
  let next = 0;
  const worker = async () => {
    while (next < pages) {
      const i = next++;
      results[i] = await provider.getCandles({ providerSymbol, timeframe: source, limit: provider.maxLimit, ...windows[i] });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pages) }, worker));

  const byTime = new Map<number, Candle>();
  for (const page of results.reverse()) for (const c of page) byTime.set(c.time, c);
  return [...byTime.values()].sort((a, b) => a.time - b.time);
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
