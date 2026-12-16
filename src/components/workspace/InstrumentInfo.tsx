import { changeClass, formatPercent, formatPrice, formatVolume } from "@/lib/market/format";
import { ASSET_CLASS_LABELS, getInstrument, HISTORICAL_ONLY_PROVIDERS, providerLabel } from "@/lib/market/instruments";
import { getProvider } from "@/lib/market/providers";
import type { Quote } from "@/lib/market/types";
import clsx from "clsx";

const DATA_KIND = { live: "Live", delayed: "Delayed", historical: "Historical only" } as const;

/** Details and 24h summary for the active instrument (SRS §3.1.4). Missing data shows "—", never a guess. */
export default function InstrumentInfo({ instrumentId, quote }: { instrumentId: string; quote?: Quote }) {
  const instrument = getInstrument(instrumentId);
  if (!instrument) return null;
  const provider = getProvider(instrument.provider);
  const p = instrument.pricePrecision;

  const rows: [string, string, string?][] = [
    ["Last", quote ? formatPrice(quote.last, p) : "—"],
    ["24h change", quote ? `${formatPrice(quote.change, p)} (${formatPercent(quote.changePercent)})` : "—", quote ? changeClass(quote.changePercent) : undefined],
    ["24h high", quote ? formatPrice(quote.high, p) : "—"],
    ["24h low", quote ? formatPrice(quote.low, p) : "—"],
    ["Bid", quote?.bid !== undefined ? formatPrice(quote.bid, p) : "—", "text-down"],
    ["Ask", quote?.ask !== undefined ? formatPrice(quote.ask, p) : "—", "text-up"],
    ["Spread", quote?.bid !== undefined && quote?.ask !== undefined ? formatPrice(quote.ask - quote.bid, p) : "—"],
    ["24h volume", quote?.volume !== undefined ? formatVolume(quote.volume) : "—"],
    ["Asset class", ASSET_CLASS_LABELS[instrument.assetClass] ?? instrument.assetClass],
    ["Source", instrument.provider === "unassigned" ? "No provider yet" : providerLabel(instrument.provider)],
    [
      "Data",
      provider
        ? DATA_KIND[provider.dataKind]
        : HISTORICAL_ONLY_PROVIDERS.has(instrument.provider)
          ? "History only (up to yesterday)"
          : instrument.status === "active"
            ? "Live (SaysTicks server)"
            : "Not available yet",
    ],
    ["Session", instrument.tradingSession],
    ["Tick size", String(instrument.tickSize)],
  ];

  return (
    <section className="max-h-[45%] shrink-0 overflow-y-auto bg-panel px-3 pb-2 text-xs">
      <h3 className="mb-1 flex items-baseline justify-between">
        <span className="text-sm font-semibold text-fg">{instrument.symbol}</span>
        <span className="truncate pl-2 text-muted">{instrument.name}</span>
      </h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map(([label, value, cls]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className={clsx("text-right tabular-nums text-fg", cls)}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
