"use client";

import { useMemo } from "react";
import { useGetQuotesQuery } from "@/store/api/marketApi";
import { useAppSelector } from "@/store/hooks";
import InstrumentInfo from "./InstrumentInfo";
import Watchlist from "./Watchlist";

/** How often prices refresh while the sidebar is on screen and the tab is focused. */
const QUOTE_REFRESH_MS = 15_000;

/**
 * Everything the right sidebar shows: the watchlist and the active instrument's details.
 * It owns the price query so both share a single request. To add another sidebar
 * section (SRS §3.1.4), render it here.
 * Only mounted while the sidebar/panel is open, so prices aren't polled when hidden.
 */
export default function SidebarContent({ onSelect }: { onSelect?: () => void }) {
  const { lists, activeId } = useAppSelector((s) => s.watchlists);
  const currentId = useAppSelector((s) => s.chart.instrumentId);
  const listIds = (lists.find((l) => l.id === activeId) ?? lists[0])?.instrumentIds;

  // Sorted so the same set of symbols always hits the same cache entry.
  const ids = useMemo(() => [...new Set([...(listIds ?? []), currentId])].sort(), [listIds, currentId]);
  const { data: quotes } = useGetQuotesQuery(ids, { pollingInterval: QUOTE_REFRESH_MS, skipPollingIfUnfocused: true });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Watchlist quotes={quotes} onSelect={onSelect} />
      <InstrumentInfo instrumentId={currentId} quote={quotes?.[currentId]} />
    </div>
  );
}
