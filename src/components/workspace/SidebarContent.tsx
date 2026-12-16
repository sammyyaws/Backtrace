"use client";

import clsx from "clsx";
import { useMemo, useState } from "react";
import { resolveInstrument } from "@/lib/market/instruments";
import { useCatalogVersion } from "@/lib/market/useCatalog";
import { useGetQuotesQuery } from "@/store/api/marketApi";
import { useAppSelector } from "@/store/hooks";
import DrawingsPanel from "../drawing/DrawingsPanel";
import ActiveIndicatorsPanel from "../indicators/ActiveIndicatorsPanel";
import InstrumentInfo from "./InstrumentInfo";
import Watchlist from "./Watchlist";

/** How often prices refresh while the sidebar is on screen and the tab is focused. */
const QUOTE_REFRESH_MS = 15_000;

type Tab = "watchlist" | "indicators" | "drawings";

/**
 * Everything the right sidebar shows, in tabs: the watchlist with the active instrument's details,
 * the active indicators (Indicator SRS §8) and the drawings list (Drawing Tools Spec §6.3). It owns the price query so both watchlist parts
 * share a single request. To add another sidebar section (SRS §3.1.4), add a tab here.
 * Only mounted while the sidebar/panel is open, so prices aren't polled when hidden.
 */
export default function SidebarContent({ onSelect }: { onSelect?: () => void }) {
  const [tab, setTab] = useState<Tab>("watchlist");
  const { lists, activeId } = useAppSelector((s) => s.watchlists);
  const currentId = useAppSelector((s) => s.chart.instrumentId);
  const drawingCount = useAppSelector((s) => s.drawings.order.filter((id) => s.drawings.byId[id].instrumentId === s.chart.instrumentId).length);
  const indicatorCount = useAppSelector((s) => s.indicators.order.length);
  const listIds = (lists.find((l) => l.id === activeId) ?? lists[0])?.instrumentIds;

  const catalog = useCatalogVersion();
  // Sorted so the same set of symbols always hits the same cache entry. Placeholders ask for the
  // listing that stands for them.
  const ids = useMemo(
    () => [...new Set([...(listIds ?? []), currentId].map((id) => resolveInstrument(id)?.id ?? id))].sort(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute when the catalog changes
    [listIds, currentId, catalog],
  );
  const { data: quotes } = useGetQuotesQuery(ids, { pollingInterval: QUOTE_REFRESH_MS, skipPollingIfUnfocused: true, skip: tab !== "watchlist" });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" aria-label="Sidebar sections" className="flex shrink-0 border-b border-line">
        {([["watchlist", "Watchlist"], ["indicators", `Indicators${indicatorCount ? ` (${indicatorCount})` : ""}`], ["drawings", `Drawings${drawingCount ? ` (${drawingCount})` : ""}`]] as const).map(([id, name]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            type="button"
            onClick={() => setTab(id)}
            className={clsx("flex-1 border-b-2 px-2 py-2 text-xs font-medium", tab === id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === "watchlist" ? (
        <>
          <Watchlist quotes={quotes} onSelect={onSelect} />
          <InstrumentInfo instrumentId={currentId} quote={quotes?.[currentId]} />
        </>
      ) : tab === "indicators" ? (
        <ActiveIndicatorsPanel />
      ) : (
        <DrawingsPanel />
      )}
    </div>
  );
}
