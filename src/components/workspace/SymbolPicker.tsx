"use client";

import clsx from "clsx";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { MdClose, MdExpandMore, MdSearch } from "react-icons/md";
import {
  BACKTESTING_PROVIDERS,
  ASSET_CLASS_LABELS,
  catalogAssetClasses,
  catalogProviders,
  hasProviderCatalog,
  providerLabel,
  searchInstruments,
} from "@/lib/market/instruments";
import type { AssetClass, Instrument } from "@/lib/market/types";
import { useCatalogVersion } from "@/lib/market/useCatalog";

interface Props {
  onPick: (instrument: Instrument) => void;
  onClose?: () => void;
  /** Ids to leave out (e.g. what the watchlist already holds). */
  exclude?: readonly string[];
  placeholder?: string;
  /** Icon at the end of each row (e.g. a "+" when adding to a watchlist). */
  rowIcon?: ReactNode;
  /** Tailwind max-height class of the result list. */
  listClassName?: string;
  autoFocus?: boolean;
  /** Shown when nothing matches the typed text (default: "No symbols match …"). */
  emptyText?: (query: string) => string;
  /** Backtesting session setup: only backtesting sources (Dukascopy); the others are listed as disabled. */
  backtesting?: boolean;
}

const MAX_RESULTS = 100;

/**
 * Symbol search used by every symbol box (chart symbol search, watchlist "Add symbol", indicator
 * symbol fields): filters the catalog as you type and shows each symbol's source (Deriv, Binance, ...).
 * Arrow keys move through the results, Enter picks, Escape closes.
 */
export default function SymbolPicker({
  onPick,
  onClose,
  exclude,
  placeholder = "Search symbol or name",
  rowIcon,
  listClassName = "max-h-80 max-md:max-h-[60dvh]",
  autoFocus = true,
  emptyText = (q) => `No symbols match “${q}”`,
  backtesting = false,
}: Props) {
  const catalog = useCatalogVersion();
  const [query, setQuery] = useState("");
  const [assetClass, setAssetClass] = useState<AssetClass | null>(null);
  const [provider, setProvider] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const classes = useMemo(
    () => catalogAssetClasses(backtesting),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute when the catalog changes
    [catalog, backtesting],
  );
  const providers = useMemo(
    () => catalogProviders(backtesting),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute when the catalog changes
    [catalog, backtesting],
  );
  const results = useMemo(
    () => searchInstruments(query, { assetClass, provider, exclude, limit: MAX_RESULTS, backtesting }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute when the catalog changes
    [query, assetClass, provider, exclude, catalog, backtesting],
  );

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (i: Instrument | undefined) => {
    if (i && i.status === "active") onPick(i);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose?.();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(results.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(results[active]);
    }
  };

  return (
    // A container, so narrow places (the sidebar) drop the asset-class label and keep the names readable.
    <div className="@container flex min-h-0 flex-1 flex-col">
      {/* shrink-0: in a short space (the sidebar) the results scroll; the search and filters never squash. */}
      <div className="flex shrink-0 items-center gap-1 border-b border-line px-2">
        <MdSearch size={16} className="shrink-0 text-muted" />
        <input
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          className="h-9 min-w-0 flex-1 bg-transparent px-1 text-sm text-fg outline-none placeholder:text-muted max-md:text-base"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              setActive(0);
            }}
            className="rounded px-1.5 py-0.5 text-[11px] text-muted hover:bg-hover hover:text-fg"
          >
            Clear
          </button>
        )}
        {onClose && (
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-muted hover:bg-hover hover:text-fg">
            <MdClose size={16} />
          </button>
        )}
      </div>

      {(classes.length > 1 || providers.length > 1) && (
        // Chips wrap onto a second row in narrow places (the sidebar), so every category stays visible.
        <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-line px-2 py-2">
          {[null, ...classes].map((c) => (
            <button
              key={c ?? "all"}
              type="button"
              onClick={() => {
                setAssetClass(c);
                setActive(0);
              }}
              className={clsx(
                "h-7 shrink-0 rounded-full border px-3 text-xs font-medium max-md:h-8",
                assetClass === c ? "border-accent bg-accent text-on-accent" : "border-line text-muted hover:bg-hover hover:text-fg",
              )}
            >
              {c ? ASSET_CLASS_LABELS[c] : "All"}
            </button>
          ))}
          {backtesting ? (
            <span className="relative inline-flex shrink-0">
              <select
                aria-label="Source"
                value={provider ?? ""}
                onChange={(e) => {
                  setProvider(e.target.value || null);
                  setActive(0);
                }}
                title="Backtesting uses sources with deep history from any date"
                className={clsx(
                  "h-7 cursor-pointer appearance-none rounded-full border border-accent bg-accent pl-3 pr-7 text-xs font-medium text-on-accent outline-none max-md:h-8",
                  "[&>option]:bg-raised [&>option]:text-fg",
                )}
              >
                {BACKTESTING_PROVIDERS.size > 1 && <option value="">Source: All</option>}
                {providers.map((p) => {
                  const ok = BACKTESTING_PROVIDERS.has(p);
                  return (
                    <option key={p} value={ok ? (BACKTESTING_PROVIDERS.size > 1 ? p : "") : p} disabled={!ok}>
                      {ok ? `Source: ${providerLabel(p)}` : `${providerLabel(p)} (not for backtesting)`}
                    </option>
                  );
                })}
              </select>
              <MdExpandMore size={16} aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-on-accent" />
            </span>
          ) : providers.length > 1 && (
            // Source: a chip with a dropdown of the data sources (Deriv, Dukascopy, ...).
            <span className="relative inline-flex shrink-0">
              <select
                aria-label="Source"
                value={provider ?? ""}
                onChange={(e) => {
                  setProvider(e.target.value || null);
                  setActive(0);
                }}
                className={clsx(
                  "h-7 cursor-pointer appearance-none rounded-full border pl-3 pr-7 text-xs font-medium outline-none max-md:h-8",
                  provider ? "border-accent bg-accent text-on-accent" : "border-line bg-transparent text-muted hover:bg-hover hover:text-fg",
                  "[&>option]:bg-raised [&>option]:text-fg",
                )}
              >
                <option value="">Source: All</option>
                {providers.map((p) => (
                  <option key={p} value={p}>
                    {providerLabel(p)}
                  </option>
                ))}
              </select>
              <MdExpandMore
                size={16}
                aria-hidden
                className={clsx("pointer-events-none absolute right-2 top-1/2 -translate-y-1/2", provider ? "text-on-accent" : "text-muted")}
              />
            </span>
          )}
        </div>
      )}

      <ul id={listId} ref={listRef} role="listbox" className={clsx("min-h-0 overflow-y-auto py-1", listClassName)}>
        {results.map((i, index) => {
          const usable = i.status === "active";
          return (
            <li key={i.id} role="option" aria-selected={index === active} data-index={index}>
              <button
                type="button"
                disabled={!usable}
                onClick={() => pick(i)}
                onMouseMove={() => index !== active && setActive(index)}
                className={clsx(
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm disabled:opacity-40 max-md:py-2.5",
                  index === active ? "bg-hover" : "hover:bg-hover",
                )}
              >
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium text-fg">{i.symbol}</span>
                  <span className="ml-2 text-xs text-muted">{i.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted">
                  {usable ? (
                    <>
                      <span className="@max-[22rem]:hidden">{ASSET_CLASS_LABELS[i.assetClass] ?? i.assetClass}</span>
                      <span className="rounded border border-line px-1.5 py-px text-fg-soft" title={`Data from ${providerLabel(i.provider)}`}>
                        {providerLabel(i.provider)}
                      </span>
                    </>
                  ) : (
                    "no data yet"
                  )}
                </span>
                {rowIcon && usable && <span className="shrink-0 text-muted">{rowIcon}</span>}
              </button>
            </li>
          );
        })}
        {results.length === 0 && (
          <li className="px-3 py-2 text-sm text-muted">
            {query ? emptyText(query) : backtesting ? "No backtesting symbols yet: the server adds Dukascopy and cTrader symbols when it starts (sync_symbols)." : "No symbols"}
          </li>
        )}
        {results.length < 5 && !backtesting && !hasProviderCatalog() && (
          <li className="px-3 py-2 text-xs text-muted">
            Forex, indices and synthetics appear once the SaysTicks server has loaded Deriv&apos;s symbols (run the backend; see its log for
            &quot;deriv: … symbols&quot;).
          </li>
        )}
        {results.length === MAX_RESULTS && <li className="px-3 py-1.5 text-[11px] text-muted">Showing the first {MAX_RESULTS}. Type more to narrow it down.</li>}
      </ul>
    </div>
  );
}
