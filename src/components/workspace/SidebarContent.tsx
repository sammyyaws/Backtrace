"use client";

import clsx from "clsx";
import { useMemo, useRef, useState } from "react";
import { MdExpandLess, MdExpandMore } from "react-icons/md";
import { useDeviceFlag, useDeviceNumber } from "@/lib/ui/devicePrefs";
import { useGetQuotesQuery } from "@/store/api/marketApi";
import { useAppSelector } from "@/store/hooks";
import DrawingsPanel from "../drawing/DrawingsPanel";
import ActiveIndicatorsPanel from "../indicators/ActiveIndicatorsPanel";
import HeightHandle from "./HeightHandle";
import InstrumentInfo from "./InstrumentInfo";
import Watchlist from "./Watchlist";

/** How often prices refresh while the sidebar is on screen and the tab is focused. */
const QUOTE_REFRESH_MS = 10_000;

type Tab = "watchlist" | "indicators" | "drawings";

/**
 * Everything the right sidebar shows, in tabs: the watchlist with the active instrument's details,
 * the active indicators (Indicator SRS §8) and the drawings list (Drawing Tools Spec §6.3). It owns the price query so both watchlist parts
 * share a single request. To add another sidebar section (SRS §3.1.4), add a tab here.
 * Only mounted while the sidebar/panel is open, so prices aren't polled when hidden.
 */
/** Symbol details' starting height, and the room always kept for the watchlist's rows. */
const DETAILS_DEFAULT_HEIGHT = 300;
const WATCHLIST_MIN_HEIGHT = 140;

export default function SidebarContent({ onSelect }: { onSelect?: () => void }) {
  const [tab, setTab] = useState<Tab>("watchlist");
  // The details of the active symbol (24h change, session, ...): shown or hidden with the toggle bar,
  // remembered on this device, and moved out of the way while a symbol is being added.
  const [detailsOpen, setDetailsOpen] = useDeviceFlag("instrumentDetailsOpen", true);
  const [adding, setAdding] = useState(false);
  // Height of the symbol details under the watchlist: drag the handle between them to resize.
  const [savedDetailsHeight, saveDetailsHeight] = useDeviceNumber("instrumentDetailsHeight", DETAILS_DEFAULT_HEIGHT);
  const [dragDetailsHeight, setDragDetailsHeight] = useState<number | null>(null);
  const detailsHeight = dragDetailsHeight ?? savedDetailsHeight;
  const containerRef = useRef<HTMLDivElement>(null);
  const { lists, activeId } = useAppSelector((s) => s.watchlists);
  const currentId = useAppSelector((s) => s.chart.instrumentId);
  const drawingCount = useAppSelector((s) => s.drawings.order.filter((id) => s.drawings.byId[id].instrumentId === s.chart.instrumentId).length);
  const indicatorCount = useAppSelector((s) => s.indicators.order.length);
  const listIds = (lists.find((l) => l.id === activeId) ?? lists[0])?.instrumentIds;

  // Sorted so the same set of symbols always hits the same cache entry.
  const ids = useMemo(() => [...new Set([...(listIds ?? []), currentId])].sort(), [listIds, currentId]);
  const { data: quotes } = useGetQuotesQuery(ids, { pollingInterval: QUOTE_REFRESH_MS, skipPollingIfUnfocused: true, skip: tab !== "watchlist" });

  return (
    <div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" aria-label="Sidebar sections" className="flex shrink-0 border-b border-line">
        {([["watchlist", "Watchlist"], ["indicators", `Indicators${indicatorCount ? ` (${indicatorCount})` : ""}`], ["drawings", `Drawings${drawingCount ? ` (${drawingCount})` : ""}`]] as const).map(([id, name]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            type="button"
            onClick={() => {
              setTab(id);
              setAdding(false); // the watchlist (and its add search) unmounts with the tab
            }}
            className={clsx("flex-1 border-b-2 px-2 py-2 text-xs font-medium", tab === id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === "watchlist" ? (
        <>
          <Watchlist quotes={quotes} onSelect={onSelect} onAddingChange={setAdding} containerRef={containerRef} />
          {!adding && (
            <>
              {detailsOpen && (
                <HeightHandle
                  label="Resize watchlist and symbol details"
                  height={detailsHeight}
                  onPreview={setDragDetailsHeight}
                  onCommit={saveDetailsHeight}
                  containerRef={containerRef}
                  defaultHeight={DETAILS_DEFAULT_HEIGHT}
                  minAbove={WATCHLIST_MIN_HEIGHT}
                />
              )}
              <button
                type="button"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen(!detailsOpen)}
                className="flex h-8 shrink-0 items-center justify-between border-t border-line px-3 text-[11px] font-medium uppercase tracking-wide text-muted hover:bg-hover hover:text-fg"
              >
                {detailsOpen ? "Hide symbol details" : "Show symbol details"}
                {detailsOpen ? <MdExpandMore size={16} /> : <MdExpandLess size={16} />}
              </button>
              {detailsOpen && (
                <div className="flex min-h-0 shrink-0 flex-col" style={{ height: detailsHeight }}>
                  <InstrumentInfo instrumentId={currentId} quote={quotes?.[currentId]} />
                </div>
              )}
            </>
          )}
        </>
      ) : tab === "indicators" ? (
        <ActiveIndicatorsPanel />
      ) : (
        <DrawingsPanel />
      )}
    </div>
  );
}
